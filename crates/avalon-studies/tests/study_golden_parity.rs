//! Deterministic textbook golden-value parity tests for clean-room built-in studies
//! and sandboxed Luau runtime (ADR-0005). The offline SMA/EMA/RSI oracle vectors
//! come from the upstream C library via scripts/ci/generate-ta-oracle.py.

use avalon_studies::{
    BuiltinStudyKind, GlobalStudyMemoryPool, StudyRunRequest, cvd_series, ema,
    evaluate_study_request, footprint_delta_series, sma, vwap_series, wilder_rsi,
};

#[test]
fn golden_textbook_parity_sma_ema_wilder_rsi_vwap_cvd_delta() {
    // 1. SMA(3) & EMA(3) exact analytical values
    let prices = [10.0, 12.0, 14.0, 16.0, 14.0, 18.0];
    let s3 = sma(&prices, 3);
    assert!(s3[0].is_nan() && s3[1].is_nan());
    assert!((s3[2] - 12.0).abs() < 1e-12);
    assert!((s3[3] - 14.0).abs() < 1e-12);
    assert!((s3[4] - (44.0 / 3.0)).abs() < 1e-12);
    assert!((s3[5] - 16.0).abs() < 1e-12);

    // EMA(3): k = 2/(3+1) = 0.5; seed = 12.0 -> 14.0 -> 14.0 -> 16.0
    let e3 = ema(&prices, 3);
    assert!(e3[0].is_nan() && e3[1].is_nan());
    assert!((e3[2] - 12.0).abs() < 1e-12);
    assert!((e3[3] - 14.0).abs() < 1e-12);
    assert!((e3[4] - 14.0).abs() < 1e-12);
    assert!((e3[5] - 16.0).abs() < 1e-12);

    // 2. Wilder RSI(4):
    // diffs: +2, +2, -1, +3 -> avg_gain = 7/4 = 1.75, avg_loss = 1/4 = 0.25 -> RS = 7 -> RSI = 87.5
    // next diff: -2 -> avg_gain = (1.75*3 + 0)/4 = 1.3125, avg_loss = (0.25*3 + 2)/4 = 0.6875
    // -> RS = 21/11 -> RSI = 100 - 100/(1 + 21/11) = 65.625
    let rsi_in = [100.0, 102.0, 104.0, 103.0, 106.0, 104.0];
    let r4 = wilder_rsi(&rsi_in, 4);
    assert!(r4[3].is_nan());
    assert!((r4[4] - 87.5).abs() < 1e-12);
    assert!((r4[5] - 65.625).abs() < 1e-12);

    // 3. VWAP exact analytical values
    let vw = vwap_series(&[100.0, 102.0, 104.0], &[10.0, 30.0, 10.0]);
    assert!((vw[0] - 100.0).abs() < 1e-12);
    assert!((vw[1] - 101.5).abs() < 1e-12);
    assert!((vw[2] - 102.0).abs() < 1e-12);

    // 4. Footprint Delta & CVD
    let buy = [12.5, 4.0, 20.0];
    let sell = [2.5, 9.0, 5.0];
    let delta = footprint_delta_series(&buy, &sell);
    let cvd = cvd_series(&buy, &sell);
    assert_eq!(delta, vec![10.0, -5.0, 15.0]);
    assert_eq!(cvd, vec![10.0, 5.0, 20.0]);
}

#[test]
fn study_engine_runs_builtin_and_sandboxed_luau_cleanly() {
    let pool = GlobalStudyMemoryPool::default();
    let closes = vec![100.0, 101.0, 102.0, 103.0, 104.0];

    let builtin_res = evaluate_study_request(
        &pool,
        &StudyRunRequest {
            bar_times: vec![],
            inputs: Default::default(),
            id: "sma-3".into(),
            builtin: Some(BuiltinStudyKind::Sma),
            period: Some(3),
            luau_script: None,
            closes: closes.clone(),
            volumes: vec![],
            buy_volumes: vec![],
            sell_volumes: vec![],
        },
    )
    .unwrap();
    assert!(builtin_res.overlay);
    assert_eq!(builtin_res.values[0], None);
    assert_eq!(builtin_res.values[2], Some(101.0));
    assert_eq!(builtin_res.values[4], Some(103.0));

    let luau_res = evaluate_study_request(
        &pool,
        &StudyRunRequest {
            bar_times: vec![],
            inputs: Default::default(),
            id: "custom-mid".into(),
            builtin: None,
            period: None,
            luau_script: Some(
                "local out = {}; for i = 1, #close do out[i] = close[i] + 0.5 end; return out"
                    .into(),
            ),
            closes,
            volumes: vec![],
            buy_volumes: vec![],
            sell_volumes: vec![],
        },
    )
    .unwrap();
    assert_eq!(luau_res.values[0], Some(100.5));
    assert_eq!(luau_res.values[4], Some(104.5));
    assert_eq!(pool.reserved_bytes(), 0);
}

#[test]
fn luau_ta_helpers_match_native_studies_and_preserve_warmup() {
    let pool = GlobalStudyMemoryPool::default();
    for (name, kind) in [
        ("sma", BuiltinStudyKind::Sma),
        ("ema", BuiltinStudyKind::Ema),
        ("rsi", BuiltinStudyKind::WilderRsi),
    ] {
        let mut req = StudyRunRequest {
            bar_times: vec![],
            inputs: Default::default(),
            id: name.into(),
            builtin: Some(kind),
            period: Some(3),
            luau_script: None,
            closes: vec![10.0, 12.0, 14.0, 11.0, 15.0],
            volumes: vec![],
            buy_volumes: vec![],
            sell_volumes: vec![],
        };
        let expected = evaluate_study_request(&pool, &req).unwrap().values;
        req.luau_script = Some(format!("return ta.{name}(close, 3)"));
        assert_eq!(
            evaluate_study_request(&pool, &req).unwrap().values,
            expected
        );
        req.luau_script = Some(format!("return ta.{name}(close, 1.5)"));
        assert!(
            evaluate_study_request(&pool, &req)
                .unwrap_err()
                .contains("period must be")
        );
        assert_eq!(pool.reserved_bytes(), 0);
    }
}

#[test]
fn native_outputs_match_ta_lib_0_8_3() {
    let fixture = include_str!("fixtures/ta-lib-0.8.3.tsv");
    for line in fixture.lines().skip(1) {
        let fields: Vec<_> = line.split('\t').collect();
        let parse = |field: &str| {
            field
                .split(',')
                .map(|v| v.parse::<f64>().unwrap())
                .collect::<Vec<_>>()
        };
        let period = fields[1].parse().unwrap();
        let closes = parse(fields[2]);
        let expected = parse(fields[3]);
        let actual = match fields[0] {
            "SMA" => sma(&closes, period),
            "EMA" => ema(&closes, period),
            "RSI" => wilder_rsi(&closes, period),
            other => panic!("unknown indicator {other}"),
        };
        assert_eq!(actual.len(), expected.len());
        for (bar, (value, oracle)) in actual.iter().zip(expected).enumerate() {
            assert!(
                (value.is_nan() && oracle.is_nan()) || (value - oracle).abs() <= 1e-9,
                "{}({period}) bar {bar}: Rust {value}, TA-Lib {oracle}",
                fields[0]
            );
        }
    }
}

#[test]
fn repeated_native_ta_calls_exhaust_budget_and_release_reservation() {
    use avalon_studies::{LuauStudyRunner, PER_STUDY_DEFAULT_CAP_BYTES};

    let pool = GlobalStudyMemoryPool::default();
    let cap = PER_STUDY_DEFAULT_CAP_BYTES;
    let runner = LuauStudyRunner::new(cap, 1500).unwrap();
    let closes = [42.0; 1024];

    // Each call costs 1024 bars. The fixed two calls exceed the shared allowance
    // without depending on the frequency of Luau's interrupt hook.
    let error = runner
        .eval_study_series(
            &pool,
            cap,
            "ta.sma(close, 2); return ta.ema(close, 2)",
            &closes,
        )
        .unwrap_err();
    assert!(
        error
            .to_string()
            .contains("study instruction budget exceeded"),
        "{error}"
    );
    assert_eq!(pool.peak_reserved_bytes(), cap);
    assert_eq!(pool.reserved_bytes(), 0);

    let recovered = runner
        .eval_study_series(&pool, cap, "return ta.ema(close, 2)", &closes)
        .unwrap();
    assert_eq!(recovered[1], 42.0);
    assert_eq!(pool.reserved_bytes(), 0);
}

#[test]
fn study_numbers_round_trip_special_samples() {
    use avalon_studies::artifact::{STUDY_GAP_I64, StudyValue};
    let samples = [
        StudyValue::Gap,
        StudyValue::Number(f64::NAN),
        StudyValue::Number(f64::INFINITY),
        StudyValue::Number(f64::NEG_INFINITY),
        StudyValue::Number(42.5),
    ];
    let json = serde_json::to_string(&samples).unwrap();
    assert_eq!(
        json,
        r#"[null,"__AVALON_NAN__","__AVALON_POS_INF__","__AVALON_NEG_INF__",42.5]"#
    );
    let decoded: [StudyValue; 5] = serde_json::from_str(&json).unwrap();
    assert_eq!(serde_json::to_string(&decoded).unwrap(), json);
    assert_eq!(
        decoded.map(StudyValue::finite),
        [None, None, None, None, Some(42.5)]
    );
    assert_eq!(
        serde_json::from_str::<StudyValue>(r#""__AVALON_NA__""#).unwrap(),
        StudyValue::Gap
    );
    assert_eq!(STUDY_GAP_I64, i64::MIN);
}

#[test]
fn luau_visual_table_publishes_typed_outputs_and_inputs() {
    use avalon_studies::artifact::{InputValue, StudyRuntime};
    let enhanced = r##"
        local length = inputs.length or 2
        return {
            version = 1, meta = { id = "internal", title = "Twice", overlay = true, runtime = "native" },
            inputs = {{ id = "length", label = "Length", kind = "int", default = 2, min = 1, max = 10 }},
            plots = {
                { id = "main", title = "Twice", kind = "line", values = { close[1] * length, "__AVALON_NA__" } },
                { id = "vol", title = "Activity", kind = "histogram", values = { 1, 2 } }
            },
            hlines = {{ id = "zero", price = 0, title = "Zero", color = "#787b86", style = "dotted", width = 1 }},
            fillBands = {{ plotA = "main", plotB = "zero", color = "#2962ff", opacity = 0.2 }},
            barColors = { "#2962ff", "#f59e0b" }
        }
    "##;
    let response = evaluate_study_request(
        &GlobalStudyMemoryPool::default(),
        &StudyRunRequest {
            id: "host-id".into(),
            builtin: None,
            period: None,
            luau_script: Some(enhanced.into()),
            closes: vec![3.0, 5.0],
            bar_times: vec![120, 180],
            inputs: [("length".into(), InputValue::Number(4.0))].into(),
            volumes: vec![],
            buy_volumes: vec![],
            sell_volumes: vec![],
        },
    )
    .unwrap();
    assert_eq!(response.values, vec![Some(12.0), None]);
    assert_eq!(response.artifact.meta.id, "host-id");
    assert_eq!(response.artifact.meta.runtime, StudyRuntime::Luau);
    assert_eq!(response.artifact.bar_times, vec![120, 180]);
    assert_eq!(response.artifact.plots.len(), 2);
    assert_eq!(
        response.artifact.fill_bands[0].plot_b.as_deref(),
        Some("zero")
    );
}
