//! Bounded research loop for a client that exchanges development-only JSON over stdio.
use avalon_replay::backtest::{Bar, Outcome, Params, run_trial};
use avalon_replay::walk_forward::{Fold, Schedule, walk_forward_until};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, BufRead, BufReader, BufWriter, Read, Write};
use std::path::Path;
use std::sync::mpsc::{self, RecvTimeoutError};
use std::time::{Duration, Instant};

type Settings = (usize, usize);
type AppResult<T> = Result<T, Box<dyn std::error::Error>>;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Objective {
    NetPnl,
    SmallestDrawdown,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Request {
    bars: Vec<Bar>,
    baseline: Params,
    allowed: Vec<Settings>,
    objective: Objective,
    trial_limit: usize,
    time_limit_ms: u64,
    seed: u64,
    initial_training_bars: usize,
    embargo_bars: usize,
    forward_bars: usize,
}

impl Request {
    fn validate(&self) -> AppResult<()> {
        let baseline = (self.baseline.fast, self.baseline.slow);
        if self.allowed.is_empty()
            || self.allowed.len() > 64
            || self.allowed.contains(&baseline)
            || self
                .allowed
                .iter()
                .collect::<std::collections::HashSet<_>>()
                .len()
                != self.allowed.len()
            || !(1..=self.allowed.len()).contains(&self.trial_limit)
            || !(1..=600_000).contains(&self.time_limit_ms)
        {
            return Err("Choose distinct settings excluding the baseline, 1–64 trials, and a time limit up to ten minutes".into());
        }
        if self.allowed.iter().copied().chain([baseline]).any(|pair| {
            self.baseline
                .strategy
                .lookback(pair)
                .is_none_or(|lookback| {
                    lookback >= self.initial_training_bars
                        || lookback >= self.forward_bars
                        || lookback > self.embargo_bars
                })
        }) {
            return Err("Each settings lookback must fit both windows and the embargo".into());
        }
        Ok(())
    }

    fn evaluate(
        &self,
        settings: Settings,
        deadline: Instant,
    ) -> Result<Option<Evaluation>, String> {
        let schedule = Schedule {
            initial_training_bars: self.initial_training_bars,
            embargo_bars: self.embargo_bars,
            forward_bars: self.forward_bars,
            periods: vec![settings],
            baseline: None,
        };
        let mut folds = Vec::new();
        let cancelled = walk_forward_until(
            &self.bars,
            self.baseline,
            &schedule,
            || Instant::now() >= deadline,
            |fold| {
                folds.push(fold);
                Ok(())
            },
        )?;
        if cancelled {
            return Ok(None);
        }
        let mut pnl = 0i128;
        let mut largest_drawdown = 0i128;
        for fold in &folds {
            let equity = fold
                .forward
                .ending_equity_micros
                .parse::<i128>()
                .map_err(|err| err.to_string())?;
            pnl = pnl
                .checked_add(equity - i128::from(self.baseline.capital_micros))
                .ok_or("Combined P&L overflow")?;
            largest_drawdown = largest_drawdown.max(
                fold.forward
                    .max_close_drawdown_micros
                    .parse::<i128>()
                    .map_err(|err| err.to_string())?,
            );
        }
        Ok(Some(Evaluation {
            pnl,
            largest_drawdown,
            folds,
        }))
    }

    fn ranking(&self, evaluation: &Evaluation) -> (i128, i128) {
        match self.objective {
            Objective::NetPnl => (evaluation.pnl, -evaluation.largest_drawdown),
            Objective::SmallestDrawdown => (-evaluation.largest_drawdown, evaluation.pnl),
        }
    }
}

struct Evaluation {
    pnl: i128,
    largest_drawdown: i128,
    folds: Vec<Fold>,
}

impl Evaluation {
    fn summary(&self) -> serde_json::Value {
        json!({
            "net_pnl_micros": self.pnl.to_string(),
            "largest_window_drawdown_micros": self.largest_drawdown.to_string(),
            "windows": self.folds.len(),
        })
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Proposal {
    parent_revision: String,
    settings: Settings,
    hypothesis: String,
}

#[derive(Serialize)]
struct Trial<'a> {
    revision: &'a str,
    proposal: Option<&'a Proposal>,
    parent_settings: Option<Settings>,
    settings: Option<Settings>,
    rejection: Option<&'a str>,
    metrics: Option<serde_json::Value>,
}

#[derive(Deserialize, Serialize)]
struct Selection {
    revision: String,
    settings: Settings,
}

#[derive(Deserialize, Serialize)]
struct Comparison {
    event: String,
    stop: String,
    proposal_attempts: usize,
    ai_completed: usize,
    seeded_completed: usize,
    seed: u64,
    baseline_metrics: serde_json::Value,
    ai: Selection,
    ai_metrics: serde_json::Value,
    seeded: Selection,
    seeded_metrics: serde_json::Value,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Holdout {
    embargo: Vec<Bar>,
    bars: Vec<Bar>,
}

fn finalize(dir: &Path, data: &Path) -> AppResult<()> {
    let request: Request =
        serde_json::from_reader(BufReader::new(File::open(dir.join("development.json"))?))?;
    request.validate()?;
    let comparison: Comparison =
        serde_json::from_reader(BufReader::new(File::open(dir.join("comparison.json"))?))?;
    let holdout: Holdout = serde_json::from_reader(BufReader::new(File::open(data)?))?;
    let development_end = request
        .bars
        .last()
        .ok_or("Missing development bars")?
        .close_ns;
    let holdout_start = holdout.bars.first().ok_or("Missing holdout bars")?.open_ns;
    if holdout.bars.len().saturating_mul(3) > 2_000_000 {
        return Err("Holdout exceeds two million total trial-bars".into());
    }
    if holdout.embargo.len() != request.embargo_bars {
        return Err("Supply the experiment’s exact embargo length before the holdout".into());
    }
    let mut previous_close = development_end;
    for bar in holdout.embargo.iter().chain(&holdout.bars) {
        if bar.open_ns < previous_close || bar.close_ns <= bar.open_ns {
            return Err(
                "Development, embargo, and holdout bars must be chronological and disjoint".into(),
            );
        }
        previous_close = bar.close_ns;
    }
    let baseline = (request.baseline.fast, request.baseline.slow);
    let selections = [
        Selection {
            revision: "baseline".into(),
            settings: baseline,
        },
        comparison.ai,
        comparison.seeded,
    ];
    if selections.iter().any(|selection| {
        let pair = selection.settings;
        (pair != baseline && !request.allowed.contains(&pair))
            || request
                .baseline
                .strategy
                .lookback(pair)
                .is_none_or(|lookback| lookback >= holdout.bars.len())
    }) {
        return Err(
            "A selected setting is out of scope or its lookback exceeds the holdout".into(),
        );
    }

    let final_dir = dir.join("final");
    fs::create_dir(&final_dir)?;
    write_json(
        &final_dir,
        "selection.json",
        &json!({
            "development_end_ns": development_end, "holdout_start_ns": holdout_start,
            "embargo_bars": request.embargo_bars, "model": request.baseline.strategy.model(),
            "baseline": selections[0], "ai": selections[1], "seeded": selections[2],
        }),
    )?;
    let score = |settings: Settings| -> Result<Outcome, String> {
        let (fast, slow) = settings;
        run_trial(
            &holdout.bars,
            Params {
                fast,
                slow,
                ..request.baseline
            },
        )
    };
    let report = json!({
        "baseline": score(selections[0].settings)?,
        "ai": score(selections[1].settings)?,
        "seeded": score(selections[2].settings)?,
    });
    write_json(&final_dir, "report.json", &report)?;
    println!("Saved {}", final_dir.join("report.json").display());
    Ok(())
}

fn write_json(dir: &Path, name: &str, value: &impl Serialize) -> AppResult<()> {
    let path = dir.join(name);
    let temp = path.with_extension("tmp");
    let mut file = BufWriter::new(File::create(&temp)?);
    serde_json::to_writer(&mut file, value)?;
    file.flush()?;
    file.get_ref().sync_all()?;
    drop(file);
    fs::rename(temp, path)?;
    Ok(())
}

fn send(output: &mut impl Write, value: &impl Serialize) -> AppResult<()> {
    serde_json::to_writer(&mut *output, value)?;
    writeln!(output)?;
    output.flush()?;
    Ok(())
}

// SplitMix64 followed by a Fisher–Yates shuffle makes the comparison independently replayable.
fn seeded_order(mut settings: Vec<Settings>, mut state: u64) -> Vec<Settings> {
    for index in (1..settings.len()).rev() {
        state = state.wrapping_add(0x9e3779b97f4a7c15);
        let mut bits = state;
        bits = (bits ^ (bits >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        bits = (bits ^ (bits >> 27)).wrapping_mul(0x94d049bb133111eb);
        bits ^= bits >> 31;
        settings.swap(index, (bits % (index + 1) as u64) as usize);
    }
    settings
}

fn run(request: &Request, dir: &Path) -> AppResult<()> {
    request.validate()?;
    let budget = Duration::from_millis(request.time_limit_ms);
    let baseline_settings = (request.baseline.fast, request.baseline.slow);
    let baseline = request
        .evaluate(baseline_settings, Instant::now() + budget)?
        .ok_or("Time limit was too short to score the baseline")?;
    fs::create_dir(dir)?;
    write_json(dir, "development.json", request)?;
    write_json(dir, "baseline.json", &baseline.folds)?;

    let (sender, receiver) = mpsc::sync_channel(0);
    std::thread::spawn(move || {
        let mut input = io::stdin().lock();
        loop {
            let mut buffer = Vec::new();
            let result = input.by_ref().take(8_193).read_until(b'\n', &mut buffer);
            let stop = match result {
                Ok(0) | Err(_) => break,
                Ok(_) => buffer.len() > 8_192,
            };
            if sender.send(buffer).is_err() || stop {
                break;
            }
        }
    });

    let mut output = io::stdout().lock();
    let mut versions = HashMap::from([("baseline".to_owned(), baseline_settings)]);
    let mut seen = std::collections::HashSet::new();
    let mut best_ai = (
        "baseline".to_owned(),
        baseline_settings,
        request.ranking(&baseline),
    );
    let mut best_seeded = best_ai.clone();
    let mut ai_metrics = baseline.summary();
    let mut seeded_metrics = ai_metrics.clone();
    let mut attempts = 0;
    let mut ai_completed = 0;
    let mut stop = "trial_limit";
    let deadline = Instant::now() + budget;
    send(
        &mut output,
        &json!({
            "event": "ready", "protocol": 1, "strategy": request.baseline.strategy,
            "baseline_settings": baseline_settings, "allowed": request.allowed,
            "objective": request.objective, "trial_limit": request.trial_limit,
            "time_limit_ms": request.time_limit_ms, "baseline": baseline.summary(),
        }),
    )?;

    for index in 1..=request.trial_limit {
        let Some(remaining) = deadline.checked_duration_since(Instant::now()) else {
            stop = "time_limit";
            break;
        };
        let bytes = match receiver.recv_timeout(remaining) {
            Ok(bytes) => bytes,
            Err(RecvTimeoutError::Timeout) => {
                stop = "time_limit";
                break;
            }
            Err(RecvTimeoutError::Disconnected) => {
                stop = "input_closed";
                break;
            }
        };
        attempts += 1;
        let revision = format!("ai-{index:02}");
        let parsed = serde_json::from_slice::<Proposal>(&bytes)
            .ok()
            .filter(|_| bytes.len() <= 8_192);
        let parent = parsed
            .as_ref()
            .and_then(|proposal| versions.get(&proposal.parent_revision))
            .copied();
        let mut rejection = None;
        let mut evaluation = None;
        match (&parsed, parent) {
            (None, _) => rejection = Some("Expected a proposal JSON line of at most 8 KiB".into()),
            (Some(_), None) => rejection = Some("Unknown parent revision".into()),
            (Some(proposal), Some(_)) if proposal.hypothesis.trim().is_empty() => {
                rejection = Some("A hypothesis is required".into());
            }
            (Some(proposal), Some(_)) if !request.allowed.contains(&proposal.settings) => {
                rejection = Some("Settings are outside the permitted set".into());
            }
            (Some(proposal), Some(_)) if !seen.insert(proposal.settings) => {
                rejection = Some("Settings already evaluated".into());
            }
            (Some(proposal), Some(_)) => match request.evaluate(proposal.settings, deadline) {
                Ok(Some(result)) => {
                    ai_completed += 1;
                    versions.insert(revision.clone(), proposal.settings);
                    if request.ranking(&result) > best_ai.2 {
                        ai_metrics = result.summary();
                        best_ai = (
                            revision.clone(),
                            proposal.settings,
                            request.ranking(&result),
                        );
                    }
                    write_json(dir, &format!("{revision}-folds.json"), &result.folds)?;
                    evaluation = Some(result);
                }
                Ok(None) => {
                    rejection = Some("Time limit reached before trial completed".into());
                    stop = "time_limit";
                }
                Err(err) => rejection = Some(err),
            },
        }
        let trial = Trial {
            revision: &revision,
            proposal: parsed.as_ref(),
            parent_settings: parent,
            settings: parsed.as_ref().map(|proposal| proposal.settings),
            rejection: rejection.as_deref(),
            metrics: evaluation.as_ref().map(Evaluation::summary),
        };
        write_json(dir, &format!("{revision}.json"), &trial)?;
        send(
            &mut output,
            &json!({"event":"development_trial", "trial":trial}),
        )?;
        if stop == "time_limit" {
            break;
        }
    }

    let seeded_deadline = Instant::now() + budget;
    let mut seeded_completed = 0;
    for (index, settings) in seeded_order(request.allowed.clone(), request.seed)
        .into_iter()
        .take(attempts)
        .enumerate()
    {
        let revision = format!("seeded-{:02}", index + 1);
        let outcome = request.evaluate(settings, seeded_deadline);
        let (evaluation, rejection) = match outcome {
            Ok(Some(evaluation)) => {
                seeded_completed += 1;
                if request.ranking(&evaluation) > best_seeded.2 {
                    seeded_metrics = evaluation.summary();
                    best_seeded = (revision.clone(), settings, request.ranking(&evaluation));
                }
                write_json(dir, &format!("{revision}-folds.json"), &evaluation.folds)?;
                (Some(evaluation), None)
            }
            Ok(None) => (
                None,
                Some("Time limit reached before trial completed".to_owned()),
            ),
            Err(err) => (None, Some(err)),
        };
        let trial = Trial {
            revision: &revision,
            proposal: None,
            parent_settings: Some(baseline_settings),
            settings: Some(settings),
            rejection: rejection.as_deref(),
            metrics: evaluation.as_ref().map(Evaluation::summary),
        };
        write_json(dir, &format!("{revision}.json"), &trial)?;
        if Instant::now() >= seeded_deadline {
            break;
        }
    }
    let report = Comparison {
        event: "comparison".into(),
        stop: stop.into(),
        proposal_attempts: attempts,
        ai_completed,
        seeded_completed,
        seed: request.seed,
        baseline_metrics: baseline.summary(),
        ai: Selection {
            revision: best_ai.0,
            settings: best_ai.1,
        },
        ai_metrics,
        seeded: Selection {
            revision: best_seeded.0,
            settings: best_seeded.1,
        },
        seeded_metrics,
    };
    write_json(dir, "comparison.json", &report)?;
    send(&mut output, &report)?;
    Ok(())
}

fn main() -> AppResult<()> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    match args.as_slice() {
        [flag, directory, holdout] if flag == "--finalize" => {
            finalize(Path::new(directory), Path::new(holdout))
        }
        [development, directory] => {
            let path = Path::new(directory);
            if path.exists() {
                return Err("Experiment output directory already exists".into());
            }
            let request = serde_json::from_reader(BufReader::new(File::open(development)?))?;
            run(&request, path)
        }
        _ => Err("Usage: strategy-experiment development.json new-output-dir | strategy-experiment --finalize experiment-dir holdout.json".into()),
    }
}
