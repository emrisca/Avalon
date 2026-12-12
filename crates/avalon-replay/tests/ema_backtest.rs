use avalon_oms::OrderSide;
use avalon_replay::backtest::{Bar, Params, run_trial};

const UNIT: i64 = 1_000_000_000;
fn fixture() -> (Vec<Bar>, Params) {
    let bars = [(10, 10), (10, 10), (10, 10), (10, 13), (20, 8), (5, 4)]
        .into_iter()
        .enumerate()
        .map(|(i, (open, close))| Bar {
            open_ns: i as i64 * UNIT,
            close_ns: (i as i64 + 1) * UNIT,
            open_e9: open * UNIT,
            close_e9: close * UNIT,
            high_e9: None,
            low_e9: None,
        })
        .collect();
    (
        bars,
        Params {
            strategy: Default::default(),
            fast: 2,
            slow: 3,
            qty_e9: UNIT,
            fee_bps: 100,
            capital_micros: 100_000_000,
        },
    )
}

#[test]
fn signal_precedes_gap_fill_and_reversal_accounts_for_both_legs() {
    let (bars, params) = fixture();
    let result = run_trial(&bars, params).unwrap();
    assert_eq!(result.fills.len(), 3);
    assert_eq!(result.fills[0].signal_ns, bars[3].close_ns);
    assert_eq!(result.fills[0].fill_ns, bars[4].open_ns);
    assert_eq!(result.fills[0].price_e9, 20 * UNIT);
    assert_eq!(result.fills[0].side, OrderSide::Buy);
    assert_eq!(result.fills[2].side, OrderSide::Sell);
    assert_eq!(result.ending_position_e9, -UNIT);
    assert_eq!(result.ending_equity_micros, "85700000");
    assert_eq!(result.realized.trades.len(), 1);
    assert_eq!(result.realized.net_pnl_micros, "-15250000");
    assert_eq!(result.realized.closed_trade_drawdown_micros, "15250000");
    assert_eq!(result.max_close_drawdown_micros, "14300000");
    assert_eq!(run_trial(&bars[..4], params).unwrap().fills.len(), 0);
    assert_eq!(
        serde_json::to_string(&result).unwrap(),
        serde_json::to_string(&run_trial(&bars, params).unwrap()).unwrap()
    );
}

#[test]
fn rejects_misaligned_market_data() {
    let (mut bars, params) = fixture();
    bars[3].open_ns -= 1;
    assert!(run_trial(&bars, params).is_err());
}

#[test]
fn future_prices_cannot_change_prior_parameter_selection() {
    use avalon_replay::walk_forward::{Schedule, walk_forward};
    let (_, params) = fixture();
    let mut bars = (0..80)
        .map(|i| Bar {
            open_ns: i * UNIT,
            close_ns: (i + 1) * UNIT,
            open_e9: (100 + i % 7) * UNIT,
            close_e9: (100 + i % 5) * UNIT,
            high_e9: None,
            low_e9: None,
        })
        .collect::<Vec<_>>();
    let schedule = Schedule {
        initial_training_bars: 24,
        embargo_bars: 6,
        forward_bars: 16,
        periods: vec![(2, 4), (3, 6)],
        baseline: Some((2, 4)),
    };
    let first = walk_forward(&bars, params, &schedule).unwrap();
    assert_eq!(first.len(), 3);
    assert_eq!(first[0].forward_start_ns, 30 * UNIT);
    bars[30].open_e9 *= 2;
    let changed = walk_forward(&bars, params, &schedule).unwrap();
    assert_eq!(
        changed[0].training_equity_micros,
        first[0].training_equity_micros
    );
    assert_eq!(changed[0].forward.params.fast, first[0].forward.params.fast);
    assert_ne!(changed[0].forward.bars_sha256, first[0].forward.bars_sha256);
}

#[test]
fn holdout_prices_do_not_change_the_frozen_settings_or_development_report() {
    use avalon_replay::walk_forward::{Schedule, freeze_holdout};
    let (_, params) = fixture();
    let mut bars = (0..100)
        .map(|i| Bar {
            open_ns: i * UNIT,
            close_ns: (i + 1) * UNIT,
            open_e9: (100 + i % 7) * UNIT,
            close_e9: (100 + i % 5) * UNIT,
            high_e9: None,
            low_e9: None,
        })
        .collect::<Vec<_>>();
    let schedule = Schedule {
        initial_training_bars: 24,
        embargo_bars: 6,
        forward_bars: 16,
        periods: vec![(2, 4), (3, 6)],
        baseline: Some((2, 4)),
    };
    let first = freeze_holdout(&bars, params, &schedule, 20)
        .unwrap()
        .score()
        .unwrap();
    bars[80].open_e9 *= 2;
    let second = freeze_holdout(&bars, params, &schedule, 20)
        .unwrap()
        .score()
        .unwrap();
    assert_eq!(first.development_end_ns, 74 * UNIT);
    assert_eq!(first.holdout_start_ns, 80 * UNIT);
    assert_eq!(
        serde_json::to_value(first.development).unwrap(),
        serde_json::to_value(second.development).unwrap()
    );
    assert_eq!(
        serde_json::to_value(first.holdout.params).unwrap(),
        serde_json::to_value(second.holdout.params).unwrap()
    );
    assert_ne!(first.holdout.bars_sha256, second.holdout.bars_sha256);
}

#[test]
fn cancellation_never_returns_a_partial_trial() {
    use avalon_replay::backtest::run_trial_until;
    use std::cell::Cell;
    let (bars, params) = fixture();
    let seen = Cell::new(0);
    let result = run_trial_until(&bars, params, || {
        seen.set(seen.get() + 1);
        seen.get() == bars.len()
    })
    .unwrap();
    assert!(result.is_none());
}

#[test]
fn rsi_reversion_waits_for_threshold_exit_and_fills_at_next_open() {
    use avalon_replay::backtest::Strategy;
    let (mut bars, base) = fixture();
    for (bar, close) in bars.iter_mut().zip([12, 11, 10, 13, 11, 9]) {
        bar.close_e9 = close * UNIT;
    }
    let params = Params {
        strategy: Strategy::RsiReversion,
        fast: 2,
        slow: 0,
        ..base
    };
    let report = run_trial(&bars, params).unwrap();
    assert_eq!(report.model, "rsi-next-open-v1");
    assert_eq!(report.fills.len(), 3);
    assert_eq!(report.fills[0].side, OrderSide::Buy);
    assert_eq!(report.fills[0].signal_ns, bars[3].close_ns);
    assert_eq!(report.fills[0].price_e9, bars[4].open_e9);
    assert_eq!(report.fills[2].side, OrderSide::Sell);
    assert_eq!(report.fills[2].signal_ns, bars[4].close_ns);
    assert_eq!(report.fills[2].price_e9, bars[5].open_e9);
}

#[test]
fn donchian_breakout_uses_only_the_prior_complete_channel() {
    use avalon_replay::backtest::Strategy;
    let (mut bars, base) = fixture();
    for (bar, (open, high, low, close)) in bars.iter_mut().zip([
        (10, 25, 9, 10),
        (10, 12, 9, 11),
        (11, 13, 10, 12),
        (12, 15, 11, 14),
        (16, 17, 7, 8),
        (5, 8, 4, 7),
    ]) {
        bar.open_e9 = open * UNIT;
        bar.high_e9 = Some(high * UNIT);
        bar.low_e9 = Some(low * UNIT);
        bar.close_e9 = close * UNIT;
    }
    let params = Params {
        strategy: Strategy::DonchianBreakout,
        fast: 2,
        slow: 0,
        ..base
    };
    let report = run_trial(&bars, params).unwrap();
    assert_eq!(report.model, "donchian-next-open-v1");
    assert_eq!(report.fills.len(), 3);
    assert_eq!(report.fills[0].signal_ns, bars[3].close_ns);
    assert_eq!(report.fills[0].price_e9, 16 * UNIT);
    assert_eq!(report.fills[2].side, OrderSide::Sell);
    bars[0].high_e9 = Some(26 * UNIT);
    assert_ne!(
        run_trial(&bars, params).unwrap().bars_sha256,
        report.bars_sha256
    );
    bars[0].high_e9 = None;
    assert!(
        run_trial(&bars, params)
            .err()
            .unwrap()
            .contains("requires high and low")
    );
}
