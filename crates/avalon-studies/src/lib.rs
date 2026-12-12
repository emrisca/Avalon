pub mod artifact;
pub mod builtins;
pub mod luau_sandbox;

pub use builtins::{cvd_series, ema, footprint_delta_series, sma, vwap_series, wilder_rsi};
pub use luau_sandbox::{
    DEFAULT_INSTRUCTION_BUDGET, GLOBAL_STUDY_MEMORY_CAP_BYTES, GlobalStudyMemoryPool,
    LuauStudyRunner, PER_STUDY_DEFAULT_CAP_BYTES, PoolReservation, StudySandboxError,
};

use artifact::{
    InputKind, InputValue, LinePattern, PlotKind, StudyHline, StudyInput, StudyInputs, StudyMeta,
    StudyPlot, StudyRuntime, StudyValue, StudyVisualArtifact,
};
use luau_sandbox::LuauStudyOutput;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BuiltinStudyKind {
    Sma,
    Ema,
    WilderRsi,
    Vwap,
    Cvd,
    FootprintDelta,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyRunRequest {
    pub id: String,
    pub builtin: Option<BuiltinStudyKind>,
    pub period: Option<usize>,
    pub luau_script: Option<String>,
    pub closes: Vec<f64>,
    #[serde(default)]
    pub bar_times: Vec<i64>,
    #[serde(default)]
    pub inputs: StudyInputs,
    #[serde(default)]
    pub volumes: Vec<f64>,
    #[serde(default)]
    pub buy_volumes: Vec<f64>,
    #[serde(default)]
    pub sell_volumes: Vec<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyRunResponse {
    pub id: String,
    pub label: String,
    pub overlay: bool,
    /// `None` encodes warm-up NaN values cleanly over JSON.
    pub values: Vec<Option<f64>>,
    pub artifact: StudyVisualArtifact,
    pub memory_pool_reserved_bytes: usize,
    pub memory_pool_peak_bytes: usize,
    pub memory_pool_cap_bytes: usize,
}

fn series_artifact(
    req: &StudyRunRequest,
    label: String,
    overlay: bool,
    runtime: StudyRuntime,
    raw: Vec<f64>,
    inputs: Vec<StudyInput>,
) -> StudyVisualArtifact {
    let mut artifact = StudyVisualArtifact::new(
        StudyMeta {
            id: req.id.clone(),
            title: label.clone(),
            short_title: None,
            overlay,
            precision: None,
            runtime,
        },
        req.bar_times.clone(),
    );
    artifact.inputs = inputs;
    artifact.plots.push(StudyPlot {
        id: "main".to_owned(),
        title: label,
        kind: PlotKind::Line,
        color: None,
        values: raw.into_iter().map(StudyValue::Number).collect(),
        colors: vec![],
        markers: vec![],
    });
    artifact
}

fn study_response(
    pool: &GlobalStudyMemoryPool,
    req: &StudyRunRequest,
    artifact: StudyVisualArtifact,
) -> Result<StudyRunResponse, String> {
    artifact.validate(
        req.closes
            .len()
            .max(req.buy_volumes.len().min(req.sell_volumes.len())),
    )?;
    let values = artifact.plots.first().map_or_else(Vec::new, |plot| {
        plot.values.iter().map(|value| value.finite()).collect()
    });
    Ok(StudyRunResponse {
        id: req.id.clone(),
        label: artifact.meta.title.clone(),
        overlay: artifact.meta.overlay,
        values,
        artifact,
        memory_pool_reserved_bytes: pool.reserved_bytes(),
        memory_pool_peak_bytes: pool.peak_reserved_bytes(),
        memory_pool_cap_bytes: GLOBAL_STUDY_MEMORY_CAP_BYTES,
    })
}

fn native_inputs(
    kind: &BuiltinStudyKind,
    period: usize,
    supplied: &StudyInputs,
) -> Vec<StudyInput> {
    let has_period = matches!(
        kind,
        BuiltinStudyKind::Sma | BuiltinStudyKind::Ema | BuiltinStudyKind::WilderRsi
    );
    let mut inputs = Vec::new();
    if has_period {
        inputs.push(StudyInput {
            id: "period".into(),
            label: "Length".into(),
            kind: InputKind::Int,
            default: InputValue::Number(period as f64),
            group: None,
            tooltip: None,
            min: Some(1.0),
            max: Some(500.0),
            step: Some(1.0),
            options: vec![],
        });
    }
    if has_period || *kind == BuiltinStudyKind::Vwap {
        let options: Vec<String> = ["close", "open", "high", "low", "hl2", "hlc3", "ohlc4"]
            .into_iter()
            .map(String::from)
            .collect();
        let default = if *kind == BuiltinStudyKind::Vwap {
            "hlc3"
        } else {
            "close"
        };
        let selected = match supplied.get("source") {
            Some(InputValue::Text(source)) if options.contains(source) => source.as_str(),
            _ => default,
        };
        inputs.push(StudyInput {
            id: "source".into(),
            label: "Source".into(),
            kind: InputKind::Source,
            default: InputValue::Text(selected.to_owned()),
            group: None,
            tooltip: None,
            min: None,
            max: None,
            step: None,
            options: options.into_iter().map(InputValue::Text).collect(),
        });
    }
    inputs
}

pub fn evaluate_study_request(
    pool: &GlobalStudyMemoryPool,
    req: &StudyRunRequest,
) -> Result<StudyRunResponse, String> {
    if !req.bar_times.is_empty()
        && (req.bar_times.len() != req.closes.len()
            || req.bar_times.windows(2).any(|pair| pair[0] >= pair[1]))
    {
        return Err("Study bar times must match closes and be strictly ascending".into());
    }
    if let Some(script) = &req.luau_script {
        let cap = PER_STUDY_DEFAULT_CAP_BYTES;
        let runner =
            LuauStudyRunner::new(cap, DEFAULT_INSTRUCTION_BUDGET).map_err(|e| e.to_string())?;
        let result = runner
            .eval_study(pool, cap, script, &req.closes, &req.inputs)
            .map_err(|e| e.to_string())?;
        let artifact = match result {
            LuauStudyOutput::Series(raw) => series_artifact(
                req,
                format!("Luau ({})", req.id),
                true,
                StudyRuntime::Luau,
                raw,
                vec![],
            ),
            LuauStudyOutput::Artifact(mut artifact) => {
                artifact.meta.id = req.id.clone();
                artifact.meta.runtime = StudyRuntime::Luau;
                if artifact.bar_times.is_empty() {
                    artifact.bar_times = req.bar_times.clone();
                }
                *artifact
            }
        };
        return study_response(pool, req, artifact);
    }

    let kind = req
        .builtin
        .clone()
        .ok_or_else(|| "either builtin or luau_script must be provided".to_string())?;
    let period = req.period.unwrap_or(14).clamp(1, 500);

    let (label, overlay, raw) = match &kind {
        BuiltinStudyKind::Sma => (format!("SMA({period})"), true, sma(&req.closes, period)),
        BuiltinStudyKind::Ema => (format!("EMA({period})"), true, ema(&req.closes, period)),
        BuiltinStudyKind::WilderRsi => (
            format!("RSI({period})"),
            false,
            wilder_rsi(&req.closes, period),
        ),
        BuiltinStudyKind::Vwap => {
            let vols = if req.volumes.len() == req.closes.len() {
                req.volumes.clone()
            } else {
                vec![1.0; req.closes.len()]
            };
            ("VWAP".to_string(), true, vwap_series(&req.closes, &vols))
        }
        BuiltinStudyKind::Cvd => (
            "CVD".to_string(),
            false,
            cvd_series(&req.buy_volumes, &req.sell_volumes),
        ),
        BuiltinStudyKind::FootprintDelta => (
            "Footprint Delta".to_string(),
            false,
            footprint_delta_series(&req.buy_volumes, &req.sell_volumes),
        ),
    };

    let mut artifact = series_artifact(
        req,
        label,
        overlay,
        StudyRuntime::Native,
        raw,
        native_inputs(&kind, period, &req.inputs),
    );
    if kind == BuiltinStudyKind::WilderRsi {
        artifact.hlines = [70, 30]
            .into_iter()
            .map(|value| StudyHline {
                id: format!("rsi-{value}"),
                price: StudyValue::Number(value.into()),
                title: value.to_string(),
                color: "rgba(148, 163, 184, 0.35)".into(),
                style: LinePattern::Dashed,
                width: 1,
            })
            .collect();
    }
    study_response(pool, req, artifact)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_sma_ema_rsi_sanity() {
        let closes = [10.0, 11.0, 12.0, 13.0, 14.0, 15.0];
        let s = sma(&closes, 3);
        assert!(s[1].is_nan());
        assert!((s[2] - 11.0).abs() < 1e-9);
        assert!((s[5] - 14.0).abs() < 1e-9);

        let r = wilder_rsi(&closes, 3);
        assert!((r[5] - 100.0).abs() < 1e-9);
    }

    #[test]
    fn luau_sandbox_blocks_escapes_nondeterminism_stale_interrupt_and_64mib_pool() {
        let pool = GlobalStudyMemoryPool::default();
        let runner = LuauStudyRunner::new(PER_STUDY_DEFAULT_CAP_BYTES, 10_000).unwrap();

        // 1. Valid study runs cleanly over zero-copy FloatSeriesView (`close`)
        let out = runner
            .eval_study_series(
                &pool,
                PER_STUDY_DEFAULT_CAP_BYTES,
                "local o = {}; for i = 1, #close do o[i] = close[i] * 2 end; return o",
                &[10.0, 20.0, 30.0],
            )
            .unwrap();
        assert_eq!(out, vec![20.0, 40.0, 60.0]);
        assert_eq!(pool.reserved_bytes(), 0);
        assert_eq!(pool.peak_reserved_bytes(), PER_STUDY_DEFAULT_CAP_BYTES);

        // 2. Hostile os/io escape blocked
        assert!(
            runner
                .eval_study_series(
                    &pool,
                    PER_STUDY_DEFAULT_CAP_BYTES,
                    "return os.execute('echo pwn')",
                    &[1.0]
                )
                .is_err()
        );

        // 3. Non-deterministic math.random is stripped for SV-09 replay determinism (RTSD-07)
        assert!(
            runner
                .eval_study_series(
                    &pool,
                    PER_STUDY_DEFAULT_CAP_BYTES,
                    "return { math.random() }",
                    &[1.0]
                )
                .is_err()
        );

        // 4. Infinite loop terminated by instruction budget AND RAII drop guard restores clean runner reuse
        assert!(
            runner
                .eval_study_series(
                    &pool,
                    PER_STUDY_DEFAULT_CAP_BYTES,
                    "while true do end",
                    &[1.0]
                )
                .is_err()
        );
        let after_timeout = runner
            .eval_study_series(
                &pool,
                PER_STUDY_DEFAULT_CAP_BYTES,
                "return { close[1] + 5 }",
                &[7.0],
            )
            .unwrap();
        assert_eq!(after_timeout, vec![12.0]);

        // 5. Global 64 MiB pool strictly allows at most 8 concurrent 8 MiB VMs (zero 4x bypass)
        let mut guards = Vec::new();
        for _ in 0..8 {
            guards.push(pool.try_reserve(PER_STUDY_DEFAULT_CAP_BYTES).unwrap());
        }
        assert_eq!(pool.reserved_bytes(), GLOBAL_STUDY_MEMORY_CAP_BYTES);
        assert!(matches!(
            pool.try_reserve(1),
            Err(StudySandboxError::GlobalPoolExceeded { .. })
        ));
        drop(guards);
        assert_eq!(pool.reserved_bytes(), 0);
    }
}
