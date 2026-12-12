//! Databento continuous futures symbology (`.v.0`, `.c.0`, `.n.0`, `.FUT`) and
//! fixed-point (`i64`/`i128`) Unadjusted / Back-Adjusted (Panama) / Ratio-Adjusted roll stitching (WP-6).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ContinuousRollRule {
    Volume,
    Calendar,
    OpenInterest,
    AllExpiries,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContinuousSymbolSpec {
    pub root: String,
    pub rule: ContinuousRollRule,
    pub rank: Option<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RollAdjustmentMode {
    Unadjusted,
    BackAdjustedPanama,
    RatioAdjusted,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContractBar {
    pub contract: String,
    pub ts_ns: i64,
    pub open_e9: i64,
    pub high_e9: i64,
    pub low_e9: i64,
    pub close_e9: i64,
    pub volume_e9: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContractSegment {
    pub contract: String,
    pub bars: Vec<ContractBar>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RollMarker {
    pub ts_ns: i64,
    pub from_contract: String,
    pub to_contract: String,
    pub label: String,
    pub additive_gap_e9: i64,
    pub ratio_e9: i64,
}

/// Parse Databento continuous futures symbology:
/// `ES.v.0` (volume roll), `ES.c.0` (calendar roll), `ES.n.0` (open-interest roll), `ES.FUT` (all expiries).
pub fn parse_continuous_symbol(symbol: &str) -> Option<ContinuousSymbolSpec> {
    let trimmed = symbol.trim();
    if let Some(root) = trimmed.strip_suffix(".FUT") {
        let root_up = root.to_ascii_uppercase();
        if !root_up.is_empty() && root_up.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Some(ContinuousSymbolSpec {
                root: root_up,
                rule: ContinuousRollRule::AllExpiries,
                rank: None,
            });
        }
        return None;
    }
    let mut parts = trimmed.split('.');
    let root = parts.next()?.to_ascii_uppercase();
    let rule_str = parts.next()?;
    let rank_str = parts.next()?;
    if parts.next().is_some() || root.is_empty() || !root.bytes().all(|b| b.is_ascii_alphanumeric())
    {
        return None;
    }
    let rule = match rule_str {
        "v" | "V" => ContinuousRollRule::Volume,
        "c" | "C" => ContinuousRollRule::Calendar,
        "n" | "N" => ContinuousRollRule::OpenInterest,
        _ => return None,
    };
    let rank: u8 = rank_str.parse().ok()?;
    Some(ContinuousSymbolSpec {
        root,
        rule,
        rank: Some(rank),
    })
}

const RATIO_SCALE_E12: i128 = 1_000_000_000_000;

fn mul_ratio_e12(price_e9: i64, ratio_e12: i128) -> Result<i64, String> {
    let scaled = i128::from(price_e9)
        .checked_mul(ratio_e12)
        .ok_or_else(|| "ratio adjustment overflow".to_string())?;
    let rounded = if scaled >= 0 {
        (scaled + RATIO_SCALE_E12 / 2) / RATIO_SCALE_E12
    } else {
        (scaled - RATIO_SCALE_E12 / 2) / RATIO_SCALE_E12
    };
    i64::try_from(rounded).map_err(|_| "ratio adjusted price out of i64 range".to_string())
}

/// Stitch ordered contract segments into a continuous futures series with visible roll markers.
/// - `Unadjusted`: concatenates segments verbatim.
/// - `BackAdjustedPanama`: shifts older segments by cumulative additive roll gaps so the newest
///   (front-month) contract retains its exact market price and every roll boundary is gap-free.
/// - `RatioAdjusted`: scales older segments by cumulative fixed-point `1e12` roll ratios so the
///   newest contract retains its exact market price and percentage returns are conserved.
pub fn stitch_continuous_futures(
    segments: &[ContractSegment],
    mode: RollAdjustmentMode,
) -> Result<(Vec<ContractBar>, Vec<RollMarker>), String> {
    let non_empty: Vec<&ContractSegment> = segments.iter().filter(|s| !s.bars.is_empty()).collect();
    if non_empty.is_empty() {
        return Ok((Vec::new(), Vec::new()));
    }

    let n = non_empty.len();
    let mut markers = Vec::with_capacity(n.saturating_sub(1));
    let mut seg_add_offset = vec![0i64; n];
    let mut seg_ratio_e12 = vec![RATIO_SCALE_E12; n];

    // Walk backward from the latest segment so the most recent contract stays unadjusted.
    for i in (0..n.saturating_sub(1)).rev() {
        let prev_last = non_empty[i].bars.last().unwrap();
        let next_first = non_empty[i + 1].bars.first().unwrap();
        if prev_last.close_e9 <= 0 || next_first.open_e9 <= 0 {
            return Err("continuous futures roll requires positive prices".into());
        }
        let gap = next_first
            .open_e9
            .checked_sub(prev_last.close_e9)
            .ok_or_else(|| "roll gap overflow".to_string())?;
        let local_ratio_e12 = (i128::from(next_first.open_e9)
            .checked_mul(RATIO_SCALE_E12)
            .ok_or_else(|| "roll ratio overflow".to_string())?
            + i128::from(prev_last.close_e9) / 2)
            / i128::from(prev_last.close_e9);
        let local_ratio_e9 = (local_ratio_e12 + 500) / 1_000;

        seg_add_offset[i] = seg_add_offset[i + 1]
            .checked_add(gap)
            .ok_or_else(|| "cumulative roll offset overflow".to_string())?;
        seg_ratio_e12[i] = (seg_ratio_e12[i + 1]
            .checked_mul(local_ratio_e12)
            .ok_or_else(|| "cumulative roll ratio overflow".to_string())?
            + RATIO_SCALE_E12 / 2)
            / RATIO_SCALE_E12;

        markers.push(RollMarker {
            ts_ns: next_first.ts_ns,
            from_contract: non_empty[i].contract.clone(),
            to_contract: non_empty[i + 1].contract.clone(),
            label: format!(
                "Roll: {} → {}",
                non_empty[i].contract,
                non_empty[i + 1].contract
            ),
            additive_gap_e9: gap,
            ratio_e9: i64::try_from(local_ratio_e9)
                .map_err(|_| "roll ratio out of i64 range".to_string())?,
        });
    }
    markers.reverse();

    let mut out = Vec::new();
    for (idx, seg) in non_empty.iter().enumerate() {
        let add = seg_add_offset[idx];
        let ratio = seg_ratio_e12[idx];
        for bar in &seg.bars {
            let (open_e9, high_e9, low_e9, close_e9) = match mode {
                RollAdjustmentMode::Unadjusted => {
                    (bar.open_e9, bar.high_e9, bar.low_e9, bar.close_e9)
                }
                RollAdjustmentMode::BackAdjustedPanama => (
                    bar.open_e9.saturating_add(add),
                    bar.high_e9.saturating_add(add),
                    bar.low_e9.saturating_add(add),
                    bar.close_e9.saturating_add(add),
                ),
                RollAdjustmentMode::RatioAdjusted => (
                    mul_ratio_e12(bar.open_e9, ratio)?,
                    mul_ratio_e12(bar.high_e9, ratio)?,
                    mul_ratio_e12(bar.low_e9, ratio)?,
                    mul_ratio_e12(bar.close_e9, ratio)?,
                ),
            };
            out.push(ContractBar {
                contract: bar.contract.clone(),
                ts_ns: bar.ts_ns,
                open_e9,
                high_e9,
                low_e9,
                close_e9,
                volume_e9: bar.volume_e9,
            });
        }
    }
    Ok((out, markers))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn continuous_symbol_parser_recognizes_databento_conventions() {
        assert_eq!(
            parse_continuous_symbol("ES.v.0"),
            Some(ContinuousSymbolSpec {
                root: "ES".into(),
                rule: ContinuousRollRule::Volume,
                rank: Some(0),
            })
        );
        assert_eq!(
            parse_continuous_symbol("NQ.c.1"),
            Some(ContinuousSymbolSpec {
                root: "NQ".into(),
                rule: ContinuousRollRule::Calendar,
                rank: Some(1),
            })
        );
        assert_eq!(
            parse_continuous_symbol("CL.n.0"),
            Some(ContinuousSymbolSpec {
                root: "CL".into(),
                rule: ContinuousRollRule::OpenInterest,
                rank: Some(0),
            })
        );
        assert_eq!(
            parse_continuous_symbol("ES.FUT"),
            Some(ContinuousSymbolSpec {
                root: "ES".into(),
                rule: ContinuousRollRule::AllExpiries,
                rank: None,
            })
        );
        assert_eq!(parse_continuous_symbol("ES.x.0"), None);
    }

    #[test]
    fn continuous_futures_stitch_conserves_panama_ranges_and_ratio_boundaries() {
        let bar = |c: &str, ts: i64, o: i64, h: i64, l: i64, cl: i64| ContractBar {
            contract: c.into(),
            ts_ns: ts,
            open_e9: o * 1_000_000_000,
            high_e9: h * 1_000_000_000,
            low_e9: l * 1_000_000_000,
            close_e9: cl * 1_000_000_000,
            volume_e9: 100 * 1_000_000_000,
        };
        let segments = vec![
            ContractSegment {
                contract: "ESH6".into(),
                bars: vec![
                    bar("ESH6", 1, 5000, 5010, 4990, 5005),
                    bar("ESH6", 2, 5005, 5020, 5000, 5010),
                ],
            },
            ContractSegment {
                contract: "ESM6".into(),
                bars: vec![
                    bar("ESM6", 3, 5050, 5060, 5045, 5055),
                    bar("ESM6", 4, 5055, 5070, 5050, 5065),
                ],
            },
        ];

        // Panama back-adjusted: gap = +40 -> ESH6 shifted by +40, ESM6 untouched
        let (panama, markers) =
            stitch_continuous_futures(&segments, RollAdjustmentMode::BackAdjustedPanama).unwrap();
        assert_eq!(markers.len(), 1);
        assert_eq!(markers[0].label, "Roll: ESH6 → ESM6");
        assert_eq!(markers[0].additive_gap_e9, 40_000_000_000);
        // Roll boundary is continuous: ESH6 last close == ESM6 first open
        assert_eq!(panama[1].close_e9, panama[2].open_e9);
        // Intra-bar range conserved exactly
        assert_eq!(panama[0].high_e9 - panama[0].low_e9, 20_000_000_000);
        // Front-month contract untouched
        assert_eq!(panama[3].close_e9, 5_065_000_000_000);

        // Ratio-adjusted: ESH6 last close scales to match ESM6 first open (within 1 tick)
        let (ratio, _) =
            stitch_continuous_futures(&segments, RollAdjustmentMode::RatioAdjusted).unwrap();
        assert!((ratio[1].close_e9 - ratio[2].open_e9).abs() <= 10);
        assert_eq!(ratio[3].close_e9, 5_065_000_000_000);
    }
}
