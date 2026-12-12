//! Expanding-window strategy selection. Each forward fold starts flat and warms up independently.
use crate::backtest::{Bar, Outcome, Params, run_trial, run_trial_until};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Schedule {
    pub initial_training_bars: usize,
    pub embargo_bars: usize,
    pub forward_bars: usize,
    pub periods: Vec<(usize, usize)>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub baseline: Option<(usize, usize)>,
}

#[derive(Serialize)]
pub struct Fold {
    pub training_end_ns: i64,
    pub forward_start_ns: i64,
    pub forward_end_ns: i64,
    pub training_equity_micros: String,
    pub forward: Outcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub baseline: Option<Outcome>,
}

pub fn walk_forward(bars: &[Bar], base: Params, schedule: &Schedule) -> Result<Vec<Fold>, String> {
    let mut folds = Vec::new();
    walk_forward_until(
        bars,
        base,
        schedule,
        || false,
        |fold| {
            folds.push(fold);
            Ok(())
        },
    )?;
    Ok(folds)
}

/// Returns true when cancelled. Only fully evaluated folds reach the callback.
pub fn walk_forward_until(
    bars: &[Bar],
    base: Params,
    schedule: &Schedule,
    cancelled: impl Fn() -> bool,
    mut completed: impl FnMut(Fold) -> Result<(), String>,
) -> Result<bool, String> {
    let Schedule {
        initial_training_bars,
        embargo_bars,
        forward_bars,
        periods,
        baseline,
    } = schedule;
    if periods.is_empty()
        || periods.len() > 64
        || periods.iter().chain(baseline.iter()).any(|&pair| {
            base.strategy.lookback(pair).is_none_or(|lookback| {
                lookback >= *initial_training_bars
                    || lookback >= *forward_bars
                    || lookback > *embargo_bars
            })
        })
    {
        return Err("Use 1–64 valid settings, windows longer than the lookback, and an embargo at least as long as the lookback".into());
    }
    if bars
        .windows(2)
        .any(|pair| pair[1].open_ns < pair[0].close_ns)
    {
        return Err("Overlapping bars across walk-forward windows".into());
    }
    let mut count = 0;
    let mut remaining_trial_bars = 2_000_000usize;
    let mut start = initial_training_bars
        .checked_add(*embargo_bars)
        .ok_or("Window overflow")?;
    while let Some(end) = start
        .checked_add(*forward_bars)
        .filter(|end| *end <= bars.len())
    {
        let training_end = start - embargo_bars;
        let cost = training_end
            .saturating_mul(periods.len())
            .saturating_add(forward_bars.saturating_mul(1 + usize::from(baseline.is_some())));
        remaining_trial_bars = remaining_trial_bars
            .checked_sub(cost)
            .ok_or("Walk-forward schedule exceeds two million trial-bars")?;
        let Some((score, params)) =
            select_settings(&bars[..training_end], base, periods, &cancelled)?
        else {
            return Ok(true);
        };
        let test = &bars[start..end];
        let Some(forward) = run_trial_until(test, params, &cancelled)? else {
            return Ok(true);
        };
        let comparison = if let Some((fast, slow)) = baseline {
            let params = Params {
                fast: *fast,
                slow: *slow,
                ..base
            };
            let Some(result) = run_trial_until(test, params, &cancelled)? else {
                return Ok(true);
            };
            Some(result)
        } else {
            None
        };
        completed(Fold {
            training_end_ns: bars[training_end - 1].close_ns,
            forward_start_ns: bars[start].open_ns,
            forward_end_ns: bars[end - 1].close_ns,
            training_equity_micros: score.to_string(),
            forward,
            baseline: comparison,
        })?;
        count += 1;
        start = end;
    }
    if count == 0 {
        return Err("History does not contain a complete forward fold".into());
    }
    Ok(false)
}

fn select_settings(
    training: &[Bar],
    base: Params,
    periods: &[(usize, usize)],
    cancelled: &impl Fn() -> bool,
) -> Result<Option<(i128, Params)>, String> {
    let mut best: Option<(i128, Params)> = None;
    for &(fast, slow) in periods {
        let params = Params { fast, slow, ..base };
        let Some(train) = run_trial_until(training, params, cancelled)? else {
            return Ok(None);
        };
        let score = train
            .ending_equity_micros
            .parse::<i128>()
            .map_err(|e| e.to_string())?;
        // Equal scores retain the first candidate in the declared search order.
        if best.is_none_or(|(previous, _)| score > previous) {
            best = Some((score, params));
        }
    }
    Ok(best)
}

#[derive(Serialize)]
pub struct HoldoutReport {
    pub development_end_ns: i64,
    pub holdout_start_ns: i64,
    pub embargo_bars: usize,
    pub development: Vec<Fold>,
    pub holdout: Outcome,
}

#[derive(Serialize)]
pub struct HoldoutSelection {
    model: &'static str,
    development_end_ns: i64,
    holdout_start_ns: i64,
    holdout_end_ns: i64,
    embargo_bars: usize,
    params: Params,
}

pub struct FrozenHoldout<'a> {
    selection: HoldoutSelection,
    development: Vec<Fold>,
    unseen: &'a [Bar],
}

impl FrozenHoldout<'_> {
    pub fn selection(&self) -> &HoldoutSelection {
        &self.selection
    }

    /// Consume the frozen candidate when measuring the previously unseen window.
    pub fn score(self) -> Result<HoldoutReport, String> {
        let holdout = run_trial(self.unseen, self.selection.params)?;
        Ok(HoldoutReport {
            development_end_ns: self.selection.development_end_ns,
            holdout_start_ns: self.selection.holdout_start_ns,
            embargo_bars: self.selection.embargo_bars,
            development: self.development,
            holdout,
        })
    }
}

/// Conduct development on a prefix, then freeze one setting before running the final window.
pub fn freeze_holdout<'a>(
    bars: &'a [Bar],
    base: Params,
    schedule: &Schedule,
    holdout_bars: usize,
) -> Result<FrozenHoldout<'a>, String> {
    if holdout_bars == 0 {
        return Err("Holdout must contain bars".into());
    }
    let holdout_start = bars
        .len()
        .checked_sub(holdout_bars)
        .ok_or("Holdout exceeds available history")?;
    let development_end = holdout_start
        .checked_sub(schedule.embargo_bars)
        .filter(|end| *end > 0)
        .ok_or("History must contain development data before the holdout embargo")?;
    if schedule.periods.iter().any(|&pair| {
        base.strategy
            .lookback(pair)
            .is_none_or(|lookback| lookback >= holdout_bars)
    }) {
        return Err("Holdout must be longer than the largest lookback".into());
    }
    if bars
        .windows(2)
        .any(|pair| pair[1].open_ns < pair[0].close_ns)
    {
        return Err("Overlapping bars across development and holdout".into());
    }
    if development_end
        .saturating_mul(schedule.periods.len())
        .saturating_add(holdout_bars)
        > 2_000_000
    {
        return Err("Holdout evaluation exceeds two million additional trial-bars".into());
    }
    let (prefix, unseen) = bars.split_at(holdout_start);
    let development_bars = &prefix[..development_end];
    let development = walk_forward(development_bars, base, schedule)?;
    let (_, frozen) = select_settings(development_bars, base, &schedule.periods, &|| false)?
        .ok_or("No eligible settings")?;
    let selection = HoldoutSelection {
        model: frozen.strategy.model(),
        development_end_ns: development_bars[development_bars.len() - 1].close_ns,
        holdout_start_ns: unseen[0].open_ns,
        holdout_end_ns: unseen[unseen.len() - 1].close_ns,
        embargo_bars: schedule.embargo_bars,
        params: frozen,
    };
    Ok(FrozenHoldout {
        selection,
        development,
        unseen,
    })
}
