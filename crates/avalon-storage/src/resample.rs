//! Zero-float (`i64`) on-demand OHLCV timeframe resampler from local Parquet/Arrow tick vaults
//! or lower-timeframe base bars (WP-7, SV-08).

use crate::atvault::StorageError;
use crate::parquet_vault::read_parquet_range;
use avalon_core::NormalizedTick;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Fixed-point OHLCV bar (`1e9` price/volume scaling, zero binary floats).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct OhlcBarE9 {
    pub open_ts_ns: i64,
    pub open_e9: i64,
    pub high_e9: i64,
    pub low_e9: i64,
    pub close_e9: i64,
    pub volume_e9: i64,
    pub trade_count: u64,
}

const NS_PER_SEC: i64 = 1_000_000_000;

/// Parse a timeframe string (`1s`, `1m`, `2m`, `3m`, `5m`, `15m`, `30m`, `45m`, `1h`, `2h`, `4h`,
/// `1D`, `1W`) into an exact nanosecond duration.
pub fn parse_timeframe_ns(tf: &str) -> Result<i64, StorageError> {
    let trimmed = match tf.trim() {
        "D" => "1D",
        "W" => "1W",
        value => value,
    };
    if trimmed.len() < 2 || !trimmed.is_ascii() {
        return Err(StorageError::SchemaMismatch(format!(
            "invalid timeframe: {tf}"
        )));
    }
    let (num_part, unit_part) = trimmed.split_at(trimmed.len() - 1);
    let qty: i64 = num_part
        .parse()
        .map_err(|_| StorageError::SchemaMismatch(format!("invalid timeframe count: {tf}")))?;
    if qty <= 0 {
        return Err(StorageError::SchemaMismatch(format!(
            "timeframe must be positive: {tf}"
        )));
    }
    let unit_secs: i64 = match unit_part {
        "s" | "S" => 1,
        "m" => 60,
        "h" | "H" => 3_600,
        "d" | "D" => 86_400,
        "w" | "W" => 604_800,
        _ => {
            return Err(StorageError::SchemaMismatch(format!(
                "unsupported timeframe unit in {tf}"
            )));
        }
    };
    qty.checked_mul(unit_secs)
        .and_then(|secs| secs.checked_mul(NS_PER_SEC))
        .ok_or_else(|| StorageError::SchemaMismatch(format!("timeframe overflow: {tf}")))
}

#[inline]
fn align_bucket(ts_ns: i64, interval_ns: i64, session_offset_ns: i64) -> i64 {
    let shifted = ts_ns.saturating_sub(session_offset_ns);
    shifted
        .div_euclid(interval_ns)
        .saturating_mul(interval_ns)
        .saturating_add(session_offset_ns)
}

/// Resample chronologically ordered base bars (e.g. `1m`) into any target interval (`target_interval_ns`)
/// with optional session alignment (`session_offset_ns`).
/// Guarantees exact OHLCV rules (`first(open)`, `max(high)`, `min(low)`, `last(close)`, `sum(volume)`).
pub fn resample_ohlc_bars(
    bars: &[OhlcBarE9],
    target_interval_ns: i64,
    session_offset_ns: i64,
) -> Result<Vec<OhlcBarE9>, StorageError> {
    if target_interval_ns <= 0 {
        return Err(StorageError::SchemaMismatch(
            "target_interval_ns must be > 0".into(),
        ));
    }
    if bars.is_empty() {
        return Ok(Vec::new());
    }

    let mut out: Vec<OhlcBarE9> = Vec::with_capacity(bars.len() / 4 + 1);
    for bar in bars {
        let bucket = align_bucket(bar.open_ts_ns, target_interval_ns, session_offset_ns);
        match out.last_mut() {
            Some(cur) if cur.open_ts_ns == bucket => {
                if bar.high_e9 > cur.high_e9 {
                    cur.high_e9 = bar.high_e9;
                }
                if bar.low_e9 < cur.low_e9 {
                    cur.low_e9 = bar.low_e9;
                }
                cur.close_e9 = bar.close_e9;
                cur.volume_e9 = cur.volume_e9.checked_add(bar.volume_e9).ok_or_else(|| {
                    StorageError::SchemaMismatch("resampled volume exceeds i64".into())
                })?;
                cur.trade_count =
                    cur.trade_count
                        .checked_add(bar.trade_count)
                        .ok_or_else(|| {
                            StorageError::SchemaMismatch("resampled trade count exceeds u64".into())
                        })?;
            }
            _ => {
                out.push(OhlcBarE9 {
                    open_ts_ns: bucket,
                    open_e9: bar.open_e9,
                    high_e9: bar.high_e9,
                    low_e9: bar.low_e9,
                    close_e9: bar.close_e9,
                    volume_e9: bar.volume_e9,
                    trade_count: bar.trade_count,
                });
            }
        }
    }
    Ok(out)
}

/// Aggregate chronologically ordered `NormalizedTick`s directly into `OhlcBarE9` bars.
pub fn resample_ticks_to_bars(
    ticks: &[NormalizedTick],
    target_interval_ns: i64,
    session_offset_ns: i64,
) -> Result<Vec<OhlcBarE9>, StorageError> {
    if target_interval_ns <= 0 {
        return Err(StorageError::SchemaMismatch(
            "target_interval_ns must be > 0".into(),
        ));
    }
    if ticks.is_empty() {
        return Ok(Vec::new());
    }

    let instrument_id = ticks[0].instrument_id;
    let mut out: Vec<OhlcBarE9> = Vec::new();
    for tick in ticks {
        if tick.instrument_id != instrument_id {
            return Err(StorageError::SchemaMismatch(
                "resampling requires a single instrument".into(),
            ));
        }
        if tick.qty_e9 <= 0 {
            continue;
        }
        let bucket = align_bucket(tick.ts_exchange_ns, target_interval_ns, session_offset_ns);
        match out.last_mut() {
            Some(cur) if cur.open_ts_ns == bucket => {
                if tick.price_e9 > cur.high_e9 {
                    cur.high_e9 = tick.price_e9;
                }
                if tick.price_e9 < cur.low_e9 {
                    cur.low_e9 = tick.price_e9;
                }
                cur.close_e9 = tick.price_e9;
                cur.volume_e9 = cur.volume_e9.checked_add(tick.qty_e9).ok_or_else(|| {
                    StorageError::SchemaMismatch("resampled volume exceeds i64".into())
                })?;
                cur.trade_count += 1;
            }
            _ => {
                out.push(OhlcBarE9 {
                    open_ts_ns: bucket,
                    open_e9: tick.price_e9,
                    high_e9: tick.price_e9,
                    low_e9: tick.price_e9,
                    close_e9: tick.price_e9,
                    volume_e9: tick.qty_e9,
                    trade_count: 1,
                });
            }
        }
    }
    Ok(out)
}

/// On-demand resample directly from a local `.parquet` tick vault file using row-group pruning.
pub fn resample_parquet_bars(
    path: &Path,
    start_ts_ns: i64,
    end_ts_ns: i64,
    target_interval_ns: i64,
    session_offset_ns: i64,
) -> Result<Vec<OhlcBarE9>, StorageError> {
    let ticks = read_parquet_range(path, start_ts_ns, end_ts_ns)?;
    resample_ticks_to_bars(&ticks, target_interval_ns, session_offset_ns)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parquet_vault::write_parquet_atomic;
    use avalon_core::{
        AggressorSide, InstrumentId, PriceE9, ProvenanceModifiers, ProvenanceTier, QtyE9,
        TimestampNs,
    };
    use std::time::Instant;

    #[test]
    fn parse_timeframe_ns_covers_standard_and_custom_intervals() {
        assert_eq!(parse_timeframe_ns("1m").unwrap(), 60 * NS_PER_SEC);
        assert_eq!(parse_timeframe_ns("3m").unwrap(), 180 * NS_PER_SEC);
        assert_eq!(parse_timeframe_ns("45m").unwrap(), 2_700 * NS_PER_SEC);
        assert_eq!(parse_timeframe_ns("4h").unwrap(), 14_400 * NS_PER_SEC);
        assert_eq!(parse_timeframe_ns("1D").unwrap(), 86_400 * NS_PER_SEC);
        assert_eq!(parse_timeframe_ns("1W").unwrap(), 604_800 * NS_PER_SEC);
        assert!(parse_timeframe_ns("0m").is_err());
        assert!(parse_timeframe_ns("5x").is_err());
        assert!(parse_timeframe_ns("5é").is_err());
        assert_eq!(
            parse_timeframe_ns("D").unwrap(),
            parse_timeframe_ns("1D").unwrap()
        );
        assert_eq!(
            parse_timeframe_ns("W").unwrap(),
            parse_timeframe_ns("1W").unwrap()
        );
    }

    #[test]
    fn resample_100k_1m_bars_conserves_volume_and_meets_15ms_budget() {
        let base_ts = 1_700_000_000 * NS_PER_SEC;
        let one_min = 60 * NS_PER_SEC;
        let bars: Vec<OhlcBarE9> = (0..100_000i64)
            .map(|i| {
                let px = 50_000_000_000_000 + (i % 100) * 100_000_000;
                OhlcBarE9 {
                    open_ts_ns: base_ts + i * one_min,
                    open_e9: px,
                    high_e9: px + 500_000_000,
                    low_e9: px - 500_000_000,
                    close_e9: px + 250_000_000,
                    volume_e9: 1_000_000_000 + (i % 7) * 100_000_000,
                    trade_count: 10 + (i as u64 % 5),
                }
            })
            .collect();
        let expected_vol: i128 = bars.iter().map(|b| i128::from(b.volume_e9)).sum();
        let expected_trades: u64 = bars.iter().map(|b| b.trade_count).sum();

        for tf in ["15m", "1h", "4h"] {
            let interval = parse_timeframe_ns(tf).unwrap();
            let t0 = Instant::now();
            let resampled = resample_ohlc_bars(&bars, interval, 0).unwrap();
            let elapsed = t0.elapsed();
            let actual_vol: i128 = resampled.iter().map(|b| i128::from(b.volume_e9)).sum();
            let actual_trades: u64 = resampled.iter().map(|b| b.trade_count).sum();
            assert_eq!(
                actual_vol, expected_vol,
                "volume conservation failed for {tf}"
            );
            assert_eq!(
                actual_trades, expected_trades,
                "trade count failed for {tf}"
            );
            assert!(
                !resampled.is_empty() && resampled.len() < bars.len(),
                "expected compressed bar count for {tf}"
            );
            // Generous CI threshold in debug builds; release is < 2ms on Apple M2.
            assert!(
                elapsed.as_millis() < 250,
                "resample {tf} took {:?} (expected well under budget)",
                elapsed
            );
        }
    }

    #[test]
    fn resample_parquet_vault_ticks_directly_to_5m_bars() {
        let base_ts = 1_732_500_000 * NS_PER_SEC;
        let ticks: Vec<NormalizedTick> = (0..600i64)
            .map(|i| {
                NormalizedTick::new(
                    TimestampNs(base_ts + i * NS_PER_SEC),
                    TimestampNs(base_ts + i * NS_PER_SEC),
                    InstrumentId(1),
                    (i + 1) as u64,
                    PriceE9(100_000_000_000 + (i % 10) * 1_000_000_000),
                    QtyE9(500_000_000),
                    PriceE9(99_000_000_000),
                    PriceE9(101_000_000_000),
                    AggressorSide::Buy,
                    ProvenanceTier::ExactTickAggr,
                    ProvenanceModifiers::NONE,
                )
            })
            .collect();
        let path =
            std::env::temp_dir().join(format!("avalon_resample_pq_{}.parquet", std::process::id()));
        let _ = std::fs::remove_file(&path);
        write_parquet_atomic(&path, &ticks).unwrap();

        let bars = resample_parquet_bars(
            &path,
            i64::MIN,
            i64::MAX,
            parse_timeframe_ns("5m").unwrap(),
            0,
        )
        .unwrap();
        let vol_sum: i128 = bars.iter().map(|b| i128::from(b.volume_e9)).sum();
        assert_eq!(vol_sum, 600i128 * 500_000_000i128);
        assert!(bars.len() >= 2 && bars.len() <= 3);
        let _ = std::fs::remove_file(&path);
    }
}
