//! Realized statistics for the single-position bar backtest.
use crate::backtest::Fill;
use avalon_core::{PriceE9, QtyE9};
use avalon_oms::OrderSide;
use serde::Serialize;

#[derive(Serialize)]
pub struct ClosedTrade {
    pub entry_ns: i64,
    pub exit_ns: i64,
    pub side: OrderSide,
    pub net_pnl_micros: String,
}

#[derive(Serialize)]
pub struct RealizedReport {
    pub trades: Vec<ClosedTrade>,
    pub winning_trades: usize,
    pub net_pnl_micros: String,
    pub gross_win_micros: String,
    pub gross_loss_micros: String,
    pub closed_trade_drawdown_micros: String,
}

pub(crate) fn realized_report(fills: &[Fill]) -> Result<RealizedReport, String> {
    let notional = |fill: &Fill| {
        PriceE9(fill.price_e9)
            .notional_micros(QtyE9(fill.qty_e9))
            .map(|amount| amount.0)
            .map_err(|err| err.to_string())
    };
    let fee = |fill: &Fill| {
        fill.fee_micros
            .parse::<i128>()
            .map_err(|err| err.to_string())
    };
    let mut entry: Option<&Fill> = None;
    let mut trades = Vec::new();
    let mut wins = 0;
    let (mut net, mut profit, mut loss, mut peak, mut drawdown) = (0, 0, 0, 0, 0);
    for fill in fills {
        if !fill.reduce_only {
            if entry.replace(fill).is_some() {
                return Err("Unexpected second opening fill in single-position replay".into());
            }
            continue;
        }
        let open = entry.take().ok_or("Closing fill has no opening fill")?;
        if fill.qty_e9 != open.qty_e9 || fill.side == open.side {
            return Err("Closing fill does not offset the open replay position".into());
        }
        let movement = notional(fill)? - notional(open)?;
        let gross = if open.side == OrderSide::Buy {
            movement
        } else {
            -movement
        };
        let realized = gross - fee(open)? - fee(fill)?;
        net += realized;
        if realized > 0 {
            wins += 1;
            profit += realized;
        } else {
            loss -= realized;
        }
        peak = peak.max(net);
        drawdown = drawdown.max(peak - net);
        trades.push(ClosedTrade {
            entry_ns: open.fill_ns,
            exit_ns: fill.fill_ns,
            side: open.side,
            net_pnl_micros: realized.to_string(),
        });
    }
    Ok(RealizedReport {
        trades,
        winning_trades: wins,
        net_pnl_micros: net.to_string(),
        gross_win_micros: profit.to_string(),
        gross_loss_micros: loss.to_string(),
        closed_trade_drawdown_micros: drawdown.to_string(),
    })
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct PreEntryDelta {
    pub start_ns: i64,
    pub end_ns: i64,
    pub trades: usize,
    pub buy_e9: String,
    pub sell_e9: String,
    pub delta_e9: String,
}

/// Measure the last five completed bars using a contiguous, recorded tick window.
/// The caller supplies the bounds of its verified recording, including the exclusive end.
pub fn pre_entry_delta(
    ticks: &[avalon_core::NormalizedTick],
    instrument: avalon_core::InstrumentId,
    recorded: std::ops::Range<i64>,
    entry_ns: i64,
    interval_ns: i64,
) -> Option<PreEntryDelta> {
    use avalon_core::{AggressorSide, ProvenanceModifiers, ProvenanceTier};
    if interval_ns <= 0 {
        return None;
    }
    let end_ns = entry_ns.checked_sub(entry_ns.rem_euclid(interval_ns))?;
    let start_ns = end_ns.checked_sub(interval_ns.checked_mul(5)?)?;
    if start_ns < recorded.start || end_ns > recorded.end {
        return None;
    }

    let (mut trades, mut buy, mut sell) = (0, 0i128, 0i128);
    for tick in ticks {
        if tick.instrument_id != instrument.0
            || !(start_ns..end_ns).contains(&tick.ts_exchange_ns)
            || tick.qty_e9 <= 0
        {
            continue;
        }
        if ProvenanceTier::from_u8(tick.provenance_tier) != Some(ProvenanceTier::ExactTickAggr)
            || tick.provenance_modifiers
                & (ProvenanceModifiers::PARTIAL_VENUE | ProvenanceModifiers::OTC_INDICATIVE)
                != 0
        {
            return None;
        }
        match AggressorSide::from_u8(tick.side) {
            AggressorSide::Buy => buy += i128::from(tick.qty_e9),
            AggressorSide::Sell => sell += i128::from(tick.qty_e9),
            AggressorSide::Unknown => return None,
        }
        trades += 1;
    }
    (trades > 0).then(|| PreEntryDelta {
        start_ns,
        end_ns,
        trades,
        buy_e9: buy.to_string(),
        sell_e9: sell.to_string(),
        delta_e9: (buy - sell).to_string(),
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PreEntryUnavailableReason {
    InvalidInterval,
    WindowNotCovered,
    NonExactProvenance,
    NoTicksInWindow,
    StorageError,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OrderflowAlignment {
    WithOrderflow,
    AgainstOrderflow,
    Neutral,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct PreEntryOrderflow {
    pub delta: PreEntryDelta,
    pub buy_stacked_imbalances: usize,
    pub sell_stacked_imbalances: usize,
    pub unfinished_auction_high: bool,
    pub unfinished_auction_low: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum PreEntryOrderflowResult {
    Available(PreEntryOrderflow),
    Unavailable { reason: PreEntryUnavailableReason },
}

pub fn classify_orderflow_alignment(
    side: OrderSide,
    orderflow: &PreEntryOrderflow,
) -> OrderflowAlignment {
    let delta = orderflow.delta.delta_e9.parse::<i128>().unwrap_or(0);
    if delta == 0 {
        return OrderflowAlignment::Neutral;
    }
    let aligned = matches!(
        (side, delta > 0),
        (OrderSide::Buy, true) | (OrderSide::Sell, false)
    );
    if aligned {
        OrderflowAlignment::WithOrderflow
    } else {
        OrderflowAlignment::AgainstOrderflow
    }
}

fn count_stacked_imbalances(
    cells: &[avalon_ipc::FootprintCell],
    flag: u8,
    min_stack: usize,
) -> usize {
    let mut stacks = 0usize;
    let mut run = 0usize;
    let mut prev_tick: Option<i64> = None;
    for cell in cells {
        let has_flag = (cell.imbalance_flags & flag) != 0;
        let contiguous = prev_tick.is_some_and(|prev| cell.price_tick == prev.saturating_add(1));
        if has_flag {
            run = if contiguous { run + 1 } else { 1 };
        } else {
            if run >= min_stack {
                stacks += 1;
            }
            run = 0;
        }
        prev_tick = Some(cell.price_tick);
    }
    if run >= min_stack {
        stacks += 1;
    }
    stacks
}

/// Capture exact pre-entry orderflow (cumulative delta, stacked diagonal imbalances,
/// and unfinished auction proximity) across the last `lookback_bars` (default 5) completed bars
/// before `entry_ns`, strictly requiring exact venue-reported aggressor ticks.
pub fn pre_entry_orderflow(
    ticks: &[avalon_core::NormalizedTick],
    instrument: avalon_core::InstrumentId,
    recorded: std::ops::Range<i64>,
    entry_ns: i64,
    interval_ns: i64,
    tick_size_e9: i64,
    lookback_bars: i64,
) -> PreEntryOrderflowResult {
    use avalon_core::{AggressorSide, Bps, ProvenanceModifiers, ProvenanceTier};
    use avalon_ipc::{BIT_BUY_IMBAL, BIT_SELL_IMBAL};
    use avalon_orderflow::FootprintSlabArena;

    if interval_ns <= 0 || tick_size_e9 <= 0 || lookback_bars <= 0 {
        return PreEntryOrderflowResult::Unavailable {
            reason: PreEntryUnavailableReason::InvalidInterval,
        };
    }
    let Some(end_ns) = entry_ns.checked_sub(entry_ns.rem_euclid(interval_ns)) else {
        return PreEntryOrderflowResult::Unavailable {
            reason: PreEntryUnavailableReason::InvalidInterval,
        };
    };
    let Some(window_ns) = interval_ns.checked_mul(lookback_bars) else {
        return PreEntryOrderflowResult::Unavailable {
            reason: PreEntryUnavailableReason::InvalidInterval,
        };
    };
    let Some(start_ns) = end_ns.checked_sub(window_ns) else {
        return PreEntryOrderflowResult::Unavailable {
            reason: PreEntryUnavailableReason::InvalidInterval,
        };
    };
    if start_ns < recorded.start || end_ns > recorded.end {
        return PreEntryOrderflowResult::Unavailable {
            reason: PreEntryUnavailableReason::WindowNotCovered,
        };
    }

    let mut arena = FootprintSlabArena::new(interval_ns, tick_size_e9, Bps(30_000));
    let (mut trades, mut buy, mut sell) = (0usize, 0i128, 0i128);
    for tick in ticks {
        if tick.instrument_id != instrument.0
            || !(start_ns..end_ns).contains(&tick.ts_exchange_ns)
            || tick.qty_e9 <= 0
        {
            continue;
        }
        if ProvenanceTier::from_u8(tick.provenance_tier) != Some(ProvenanceTier::ExactTickAggr)
            || tick.provenance_modifiers
                & (ProvenanceModifiers::PARTIAL_VENUE | ProvenanceModifiers::OTC_INDICATIVE)
                != 0
        {
            return PreEntryOrderflowResult::Unavailable {
                reason: PreEntryUnavailableReason::NonExactProvenance,
            };
        }
        match AggressorSide::from_u8(tick.side) {
            AggressorSide::Buy => buy += i128::from(tick.qty_e9),
            AggressorSide::Sell => sell += i128::from(tick.qty_e9),
            AggressorSide::Unknown => {
                return PreEntryOrderflowResult::Unavailable {
                    reason: PreEntryUnavailableReason::NonExactProvenance,
                };
            }
        }
        arena.ingest_tick(tick);
        trades += 1;
    }
    if trades == 0 {
        return PreEntryOrderflowResult::Unavailable {
            reason: PreEntryUnavailableReason::NoTicksInWindow,
        };
    }
    arena.seal_active_bar();

    let mut buy_stacked_imbalances = 0usize;
    let mut sell_stacked_imbalances = 0usize;
    let mut unfinished_auction_high = false;
    let mut unfinished_auction_low = false;

    for bar in &arena.bars {
        let start = bar.cell_offset as usize;
        let end = start
            .saturating_add(bar.cell_count as usize)
            .min(arena.cells.len());
        let slice = &arena.cells[start..end];
        buy_stacked_imbalances += count_stacked_imbalances(slice, BIT_BUY_IMBAL, 3);
        sell_stacked_imbalances += count_stacked_imbalances(slice, BIT_SELL_IMBAL, 3);
        if let Some(high_cell) = slice.iter().find(|c| c.price_tick == bar.high_tick)
            && high_cell.bid_vol_e9 > 0
            && high_cell.ask_vol_e9 > 0
        {
            unfinished_auction_high = true;
        }
        if let Some(low_cell) = slice.iter().find(|c| c.price_tick == bar.low_tick)
            && low_cell.bid_vol_e9 > 0
            && low_cell.ask_vol_e9 > 0
        {
            unfinished_auction_low = true;
        }
    }

    PreEntryOrderflowResult::Available(PreEntryOrderflow {
        delta: PreEntryDelta {
            start_ns,
            end_ns,
            trades,
            buy_e9: buy.to_string(),
            sell_e9: sell.to_string(),
            delta_e9: (buy - sell).to_string(),
        },
        buy_stacked_imbalances,
        sell_stacked_imbalances,
        unfinished_auction_high,
        unfinished_auction_low,
    })
}

/// Stream recorded ticks from an `.atvault` segment and compute exact pre-entry orderflow
/// for a trade at `entry_ns`, failing closed if the recording does not cover the full window.
pub fn pre_entry_orderflow_from_atvault(
    path: &std::path::Path,
    instrument: avalon_core::InstrumentId,
    entry_ns: i64,
    interval_ns: i64,
    tick_size_e9: i64,
    lookback_bars: i64,
) -> PreEntryOrderflowResult {
    pre_entry_orderflow_batch_from_atvault(
        path,
        instrument,
        &[entry_ns],
        interval_ns,
        tick_size_e9,
        lookback_bars,
    )
    .pop()
    .expect("one result for one entry")
}

/// Read the archive once, keeping ticks only within windows used by the report.
pub fn pre_entry_orderflow_batch_from_atvault(
    path: &std::path::Path,
    instrument: avalon_core::InstrumentId,
    entries_ns: &[i64],
    interval_ns: i64,
    tick_size_e9: i64,
    lookback_bars: i64,
) -> Vec<PreEntryOrderflowResult> {
    let unavailable = |reason| {
        entries_ns
            .iter()
            .map(|_| PreEntryOrderflowResult::Unavailable { reason })
            .collect()
    };
    if entries_ns.is_empty() {
        return Vec::new();
    }
    if interval_ns <= 0 || tick_size_e9 <= 0 || lookback_bars <= 0 {
        return unavailable(PreEntryUnavailableReason::InvalidInterval);
    }
    let Some(width) = interval_ns.checked_mul(lookback_bars) else {
        return unavailable(PreEntryUnavailableReason::InvalidInterval);
    };
    let window = |entry: i64| {
        let end = entry.checked_sub(entry.rem_euclid(interval_ns))?;
        Some(end.checked_sub(width)?..end)
    };
    let mut windows: Vec<_> = entries_ns.iter().copied().filter_map(window).collect();
    if windows.is_empty() {
        return unavailable(PreEntryUnavailableReason::InvalidInterval);
    }
    windows.sort_unstable_by_key(|range| range.start);

    let Ok(mut reader) = avalon_storage::AtVaultBlockReader::open(path) else {
        return unavailable(PreEntryUnavailableReason::StorageError);
    };
    let mut min_ts = i64::MAX;
    let mut max_ts = i64::MIN;
    let mut ticks = Vec::new();
    loop {
        let block = match reader.next_block() {
            Ok(Some(block)) => block,
            Ok(None) => break,
            Err(_) => return unavailable(PreEntryUnavailableReason::StorageError),
        };
        for tick in block {
            if tick.instrument_id != instrument.0 {
                continue;
            }
            let ts = tick.ts_exchange_ns;
            min_ts = min_ts.min(ts);
            max_ts = max_ts.max(ts);
            // All windows are the same width, so the latest start also has the latest end.
            let index = windows.partition_point(|range| range.start <= ts);
            if index > 0 && ts < windows[index - 1].end {
                ticks.push(tick);
            }
        }
    }
    ticks.sort_by_key(|tick| tick.ts_exchange_ns);
    let recorded = min_ts..max_ts.saturating_add(1);
    entries_ns
        .iter()
        .map(|&entry| {
            let Some(range) = window(entry) else {
                return PreEntryOrderflowResult::Unavailable {
                    reason: PreEntryUnavailableReason::InvalidInterval,
                };
            };
            let from = ticks.partition_point(|tick| tick.ts_exchange_ns < range.start);
            let to = ticks.partition_point(|tick| tick.ts_exchange_ns < range.end);
            pre_entry_orderflow(
                &ticks[from..to],
                instrument,
                recorded.clone(),
                entry,
                interval_ns,
                tick_size_e9,
                lookback_bars,
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use avalon_core::{AggressorSide, InstrumentId, NormalizedTick, ProvenanceTier};
    use avalon_storage::append_atvault_block;

    #[test]
    fn pre_entry_delta_requires_exact_recording_and_ignores_entry_bar() {
        let tick = |time, side, provenance, instrument, quantity| NormalizedTick {
            ts_exchange_ns: time,
            instrument_id: instrument,
            qty_e9: quantity,
            side,
            provenance_tier: provenance,
            ..NormalizedTick::default()
        };
        let exact = ProvenanceTier::ExactTickAggr as u8;
        let estimated = ProvenanceTier::EstimatedTickRule as u8;
        let buy = AggressorSide::Buy as u8;
        let sell = AggressorSide::Sell as u8;
        let mut ticks = [
            tick(49, buy, exact, 1, 999),
            tick(50, buy, exact, 1, 8),
            tick(99, sell, exact, 1, 3),
            tick(85, buy, estimated, 2, 888),
            tick(100, buy, estimated, 1, 777),
        ];
        let result = pre_entry_delta(&ticks, InstrumentId(1), 50..103, 103, 10).unwrap();
        assert_eq!(result.trades, 2);
        assert_eq!(result.delta_e9, "5");
        assert!(pre_entry_delta(&ticks, InstrumentId(1), 51..103, 103, 10).is_none());
        ticks[2].provenance_tier = estimated;
        assert!(pre_entry_delta(&ticks, InstrumentId(1), 50..103, 103, 10).is_none());
    }

    #[test]
    fn pre_entry_orderflow_atvault_detects_stacked_imbalance_and_unfinished_auction() {
        let make = |ts, px, qty, side| NormalizedTick {
            ts_exchange_ns: ts,
            ts_recv_ns: ts,
            instrument_id: 1,
            price_e9: px,
            qty_e9: qty,
            side: side as u8,
            provenance_tier: ProvenanceTier::ExactTickAggr as u8,
            ..NormalizedTick::default()
        };
        // Bar interval 10ns, tick size 1_000_000_000 (1.0), entry at 105ns -> window [50, 100)
        let ticks = vec![
            make(40, 99_000_000_000, 1_000_000_000, AggressorSide::Sell),
            // Inside bar [50, 60): create 3 consecutive diagonal buy imbalances at ticks 101, 102, 103
            // plus an unfinished auction at high tick 103 (both bid and ask > 0)
            make(51, 100_000_000_000, 1_000_000_000, AggressorSide::Sell),
            make(52, 101_000_000_000, 5_000_000_000, AggressorSide::Buy),
            make(53, 101_000_000_000, 1_000_000_000, AggressorSide::Sell),
            make(54, 102_000_000_000, 5_000_000_000, AggressorSide::Buy),
            make(55, 102_000_000_000, 1_000_000_000, AggressorSide::Sell),
            make(56, 103_000_000_000, 5_000_000_000, AggressorSide::Buy),
            make(57, 103_000_000_000, 1_000_000_000, AggressorSide::Sell),
            // Trailing tick after window so recording covers [40, 110)
            make(109, 104_000_000_000, 1_000_000_000, AggressorSide::Buy),
        ];

        let path = std::env::temp_dir().join(format!(
            "avalon_pre_entry_of_{}.atvault",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        append_atvault_block(&path, &ticks).unwrap();

        let res =
            pre_entry_orderflow_from_atvault(&path, InstrumentId(1), 105, 10, 1_000_000_000, 5);
        let PreEntryOrderflowResult::Available(of) = res else {
            panic!("expected available pre-entry orderflow, got {res:?}");
        };
        assert_eq!(of.delta.trades, 7);
        assert_eq!(of.delta.delta_e9, "11000000000");
        assert_eq!(of.buy_stacked_imbalances, 1);
        assert_eq!(of.sell_stacked_imbalances, 0);
        assert!(of.unfinished_auction_high);
        assert!(!of.unfinished_auction_low);
        assert_eq!(
            classify_orderflow_alignment(OrderSide::Buy, &of),
            OrderflowAlignment::WithOrderflow
        );
        assert_eq!(
            classify_orderflow_alignment(OrderSide::Sell, &of),
            OrderflowAlignment::AgainstOrderflow
        );

        // Uncovered window (entry at 150 -> window [100, 150) exceeds max_ts 109)
        let missing =
            pre_entry_orderflow_from_atvault(&path, InstrumentId(1), 150, 10, 1_000_000_000, 5);
        assert_eq!(
            missing,
            PreEntryOrderflowResult::Unavailable {
                reason: PreEntryUnavailableReason::WindowNotCovered
            }
        );

        let batch = pre_entry_orderflow_batch_from_atvault(
            &path,
            InstrumentId(1),
            &[150, 105, 105],
            10,
            1_000_000_000,
            5,
        );
        assert_eq!(
            batch,
            vec![
                missing,
                pre_entry_orderflow_from_atvault(&path, InstrumentId(1), 105, 10, 1_000_000_000, 5,),
                PreEntryOrderflowResult::Available(of)
            ]
        );

        let _ = std::fs::remove_file(&path);
    }
}
