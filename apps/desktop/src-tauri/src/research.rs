use avalon_core::parse_decimal_e9;
use avalon_replay::backtest::{Bar, Fill, Outcome, Params, Strategy, SweepInput, run_trial_until};
use avalon_replay::walk_forward::{Schedule, walk_forward_until};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

#[derive(Default)]
pub struct ResearchState(Mutex<Option<(String, Arc<AtomicBool>)>>);

struct ActiveRun<'a> {
    research: &'a ResearchState,
    cancelled: Arc<AtomicBool>,
}

impl Drop for ActiveRun<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.research.0.lock() {
            *active = None;
        }
    }
}

impl ResearchState {
    fn begin(&self, run_id: &str) -> Result<ActiveRun<'_>, String> {
        if !valid_run_id(run_id) {
            return Err("Invalid run ID".into());
        }
        let mut active = self.0.lock().map_err(|err| err.to_string())?;
        if active.is_some() {
            return Err("A research run is already active".into());
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        *active = Some((run_id.to_owned(), cancelled.clone()));
        Ok(ActiveRun {
            research: self,
            cancelled,
        })
    }
}

#[tauri::command]
pub fn cancel_research_sweep(
    run_id: String,
    research: State<'_, ResearchState>,
) -> Result<(), String> {
    let active = research.0.lock().map_err(|err| err.to_string())?;
    if let Some((_, flag)) = active.as_ref().filter(|(id, _)| *id == run_id) {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}

fn write_json(path: &Path, value: &impl Serialize) -> Result<(), String> {
    let temp = path.with_extension("tmp");
    let file = fs::File::create(&temp).map_err(|err| err.to_string())?;
    let mut writer = std::io::BufWriter::new(file);
    serde_json::to_writer(&mut writer, value).map_err(|err| err.to_string())?;
    let file = writer.into_inner().map_err(|err| err.to_string())?;
    file.sync_all().map_err(|err| err.to_string())?;
    fs::rename(temp, path).map_err(|err| err.to_string())
}

#[derive(Deserialize)]
pub struct ResearchBar {
    open_sec: i64,
    close_sec: i64,
    open: String,
    close: String,
    high: Option<String>,
    low: Option<String>,
}

fn decimal(s: &str) -> Result<i64, String> {
    parse_decimal_e9(s).map_err(|err| err.to_string())
}

#[derive(Deserialize, Serialize)]
pub struct TrialSummary {
    fast: usize,
    slow: usize,
    fills: usize,
    ending_equity_micros: String,
    max_close_drawdown_micros: String,
    bars_sha256: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    forward: Option<ForwardComparison>,
}

impl From<&Outcome> for TrialSummary {
    fn from(result: &Outcome) -> Self {
        Self {
            fast: result.params.fast,
            slow: result.params.slow,
            fills: result.fills.len(),
            ending_equity_micros: result.ending_equity_micros.clone(),
            max_close_drawdown_micros: result.max_close_drawdown_micros.clone(),
            bars_sha256: result.bars_sha256.clone(),
            forward: None,
        }
    }
}

#[derive(Deserialize, Serialize, PartialEq)]
pub struct ResearchContext {
    #[serde(default)]
    strategy: Strategy,
    symbol: String,
    source: String,
    timeframe: String,
}

#[derive(Deserialize, Serialize)]
struct SweepMetadata {
    id: String,
    context: ResearchContext,
    saved_at_sec: u64,
    start_sec: i64,
    end_sec: i64,
    bar_count: usize,
}

#[derive(Deserialize, Serialize)]
pub struct SavedSweep {
    #[serde(flatten)]
    metadata: SweepMetadata,
    #[serde(flatten)]
    result: SweepResult,
}

#[tauri::command]
pub async fn list_research_sweeps(
    context: ResearchContext,
    desktop: State<'_, crate::DesktopState>,
) -> Result<Vec<SavedSweep>, String> {
    let root = desktop.data_dir.join("research");
    tauri::async_runtime::spawn_blocking(move || {
        let entries = match fs::read_dir(root) {
            Ok(entries) => entries,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(err) => return Err(err.to_string()),
        };
        let mut saved = Vec::new();
        for entry in entries {
            let path = entry.map_err(|err| err.to_string())?.path();
            let Ok(file) = fs::File::open(path.join("metadata.json")) else {
                continue;
            };
            let Ok(metadata) =
                serde_json::from_reader::<_, SweepMetadata>(std::io::BufReader::new(file))
            else {
                continue;
            };
            if metadata.context != context {
                continue;
            }
            let Ok(file) = fs::File::open(path.join("result.json")) else {
                continue;
            };
            let Ok(result) = serde_json::from_reader(std::io::BufReader::new(file)) else {
                continue;
            };
            saved.push(SavedSweep { metadata, result });
        }
        saved.sort_unstable_by(|a, b| {
            b.metadata
                .saved_at_sec
                .cmp(&a.metadata.saved_at_sec)
                .then_with(|| b.metadata.id.cmp(&a.metadata.id))
        });
        saved.truncate(30);
        Ok(saved)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[derive(Deserialize)]
struct StoredTrial {
    fills: Vec<Fill>,
}

#[derive(Serialize)]
struct FillRow {
    signal_sec: i64,
    fill_sec: i64,
    side: avalon_oms::OrderSide,
    price_e9: String,
    qty_e9: String,
    fee_micros: String,
}

#[derive(Serialize)]
pub struct FillPage {
    total: usize,
    fills: Vec<FillRow>,
}

fn valid_run_id(run_id: &str) -> bool {
    run_id.len() == 32 && run_id.bytes().all(|c| c.is_ascii_hexdigit())
}

#[tauri::command]
pub async fn read_research_fills(
    run_id: String,
    index: usize,
    offset: usize,
    desktop: State<'_, crate::DesktopState>,
) -> Result<FillPage, String> {
    if !valid_run_id(&run_id) {
        return Err("Invalid trial reference".into());
    }
    let path = desktop
        .data_dir
        .join("research")
        .join(run_id)
        .join(format!("trial-{index:02}.json"));
    tauri::async_runtime::spawn_blocking(move || {
        let file = fs::File::open(path).map_err(|err| err.to_string())?;
        let data: StoredTrial = serde_json::from_reader(std::io::BufReader::new(file))
            .map_err(|err| err.to_string())?;
        let total = data.fills.len();
        let fills = data
            .fills
            .into_iter()
            .skip(offset)
            .take(50)
            .map(|fill| FillRow {
                signal_sec: fill.signal_ns / 1_000_000_000,
                fill_sec: fill.fill_ns / 1_000_000_000,
                side: fill.side,
                price_e9: fill.price_e9.to_string(),
                qty_e9: fill.qty_e9.to_string(),
                fee_micros: fill.fee_micros,
            })
            .collect();
        Ok(FillPage { total, fills })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[derive(Deserialize, Serialize)]
pub struct SweepResult {
    cancelled: bool,
    #[serde(default)]
    is_forward: bool,
    trials: Vec<TrialSummary>,
}

#[expect(
    clippy::too_many_arguments,
    reason = "Preserve the desktop IPC request fields"
)]
#[tauri::command]
pub async fn research_sweep(
    run_id: String,
    context: ResearchContext,
    bars: Vec<ResearchBar>,
    periods: Vec<(usize, usize)>,
    capital: String,
    quantity: String,
    fee_bps: u16,
    research: State<'_, ResearchState>,
    desktop: State<'_, crate::DesktopState>,
) -> Result<SweepResult, String> {
    let active = research.begin(&run_id)?;
    let cancelled = active.cancelled.clone();
    let root = desktop.data_dir.join("research");
    tauri::async_runtime::spawn_blocking(move || {
        let (bars, base) = prepare(bars, &capital, &quantity, fee_bps, context.strategy)?;
        let (directory, metadata) = create_run(&root, run_id, context, &bars)?;
        let input = SweepInput {
            version: 1,
            strategy: base.strategy,
            model: base.strategy.model().to_owned(),
            bars,
            periods,
            capital_micros: base.capital_micros,
            qty_e9: base.qty_e9,
            fee_bps: base.fee_bps,
        };
        persist_sweep(&directory, &metadata, &input, || {
            cancelled.load(Ordering::Relaxed)
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

fn create_run(
    root: &Path,
    id: String,
    context: ResearchContext,
    bars: &[Bar],
) -> Result<(std::path::PathBuf, SweepMetadata), String> {
    let metadata = SweepMetadata {
        id,
        context,
        saved_at_sec: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|err| err.to_string())?
            .as_secs(),
        start_sec: bars.first().ok_or("History is empty")?.open_ns / 1_000_000_000,
        end_sec: bars.last().ok_or("History is empty")?.close_ns / 1_000_000_000,
        bar_count: bars.len(),
    };
    fs::create_dir_all(root).map_err(|err| err.to_string())?;
    let path = root.join(&metadata.id);
    fs::create_dir(&path).map_err(|err| err.to_string())?;
    Ok((path, metadata))
}

fn persist_sweep(
    directory: &Path,
    metadata: &SweepMetadata,
    input: &SweepInput,
    cancelled: impl Fn() -> bool,
) -> Result<SweepResult, String> {
    let candidates = input.candidates()?;
    write_json(&directory.join("request.json"), input)?;
    write_json(&directory.join("metadata.json"), metadata)?;
    let mut trials = Vec::new();
    for (index, params) in candidates.enumerate() {
        let outcome = run_trial_until(&input.bars, params, &cancelled)?;
        let Some(outcome) = outcome else { break };
        write_json(&directory.join(format!("trial-{index:02}.json")), &outcome)?;
        trials.push(TrialSummary::from(&outcome));
    }
    let result = SweepResult {
        cancelled: trials.len() < input.periods.len(),
        is_forward: false,
        trials,
    };
    write_json(&directory.join("result.json"), &result)?;
    Ok(result)
}

fn prepare(
    bars: Vec<ResearchBar>,
    capital: &str,
    quantity: &str,
    fee_bps: u16,
    strategy: Strategy,
) -> Result<(Vec<Bar>, Params), String> {
    let nanos = |s: i64| {
        s.checked_mul(1_000_000_000)
            .ok_or("Timestamp outside supported range")
    };
    let converted = bars
        .into_iter()
        .map(|bar| {
            Ok(Bar {
                open_ns: nanos(bar.open_sec)?,
                close_ns: nanos(bar.close_sec)?,
                open_e9: decimal(&bar.open)?,
                close_e9: decimal(&bar.close)?,
                high_e9: bar.high.as_deref().map(decimal).transpose()?,
                low_e9: bar.low.as_deref().map(decimal).transpose()?,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    let qty_e9 = decimal(quantity)?;
    let capital_micros = decimal(capital)? / 1000;
    Ok((
        converted,
        Params {
            strategy,
            fast: 0,
            slow: 0,
            capital_micros,
            qty_e9,
            fee_bps,
        },
    ))
}

#[derive(Deserialize, Serialize)]
struct ForwardComparison {
    start_sec: i64,
    end_sec: i64,
    selected_pnl_micros: String,
    baseline_pnl_micros: String,
}

#[derive(Serialize)]
struct SavedForwardRequest<'a> {
    bars: &'a [Bar],
    params: Params,
    walk_forward: &'a Schedule,
}

#[expect(
    clippy::too_many_arguments,
    reason = "Preserve the desktop IPC request fields"
)]
#[tauri::command]
pub async fn research_forward(
    run_id: String,
    context: ResearchContext,
    bars: Vec<ResearchBar>,
    schedule: Schedule,
    capital: String,
    quantity: String,
    fee_bps: u16,
    research: State<'_, ResearchState>,
    desktop: State<'_, crate::DesktopState>,
) -> Result<SweepResult, String> {
    if schedule.baseline.is_none() {
        return Err("Choose baseline settings for comparison".into());
    }
    let active = research.begin(&run_id)?;
    let cancelled = active.cancelled.clone();
    let root = desktop.data_dir.join("research");
    tauri::async_runtime::spawn_blocking(move || {
        let (bars, base) = prepare(bars, &capital, &quantity, fee_bps, context.strategy)?;
        let (directory, metadata) = create_run(&root, run_id, context, &bars)?;
        persist_forward(&directory, &metadata, &bars, base, &schedule, || {
            cancelled.load(Ordering::Relaxed)
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

fn persist_forward(
    directory: &Path,
    metadata: &SweepMetadata,
    bars: &[Bar],
    base: Params,
    schedule: &Schedule,
    cancelled: impl Fn() -> bool,
) -> Result<SweepResult, String> {
    write_json(
        &directory.join("request.json"),
        &SavedForwardRequest {
            bars,
            params: base,
            walk_forward: schedule,
        },
    )?;
    write_json(&directory.join("metadata.json"), metadata)?;
    let pnl = |outcome: &Outcome| {
        outcome
            .ending_equity_micros
            .parse::<i128>()
            .map(|equity| (equity - i128::from(base.capital_micros)).to_string())
            .map_err(|err| err.to_string())
    };
    let mut trials = Vec::new();
    let cancelled = walk_forward_until(bars, base, schedule, cancelled, |fold| {
        let baseline = fold.baseline.as_ref().ok_or("Missing baseline result")?;
        let mut trial = TrialSummary::from(&fold.forward);
        trial.forward = Some(ForwardComparison {
            start_sec: fold.forward_start_ns / 1_000_000_000,
            end_sec: fold.forward_end_ns / 1_000_000_000,
            selected_pnl_micros: pnl(&fold.forward)?,
            baseline_pnl_micros: pnl(baseline)?,
        });
        let index = trials.len();
        write_json(
            &directory.join(format!("trial-{index:02}.json")),
            &fold.forward,
        )?;
        write_json(
            &directory.join(format!("baseline-{index:02}.json")),
            baseline,
        )?;
        trials.push(trial);
        Ok(())
    })?;
    let result = SweepResult {
        is_forward: true,
        cancelled,
        trials,
    };
    write_json(&directory.join("result.json"), &result)?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    #[test]
    fn cancellation_persists_completed_trial_and_omits_partial_trial() {
        let directory = std::env::temp_dir().join(format!(
            "avalon-sweep-test-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&directory).unwrap();
        let bars: Vec<Bar> = (0..12)
            .map(|i| Bar {
                open_ns: i * 1_000_000_000,
                close_ns: (i + 1) * 1_000_000_000,
                open_e9: 100_000_000_000,
                close_e9: (100 + i % 3) * 1_000_000_000,
                high_e9: None,
                low_e9: None,
            })
            .collect();
        let metadata = SweepMetadata {
            id: "test".into(),
            context: ResearchContext {
                strategy: Strategy::EmaCross,
                symbol: "TEST".into(),
                source: "fixture".into(),
                timeframe: "1s".into(),
            },
            saved_at_sec: 100,
            start_sec: 0,
            end_sec: 12,
            bar_count: bars.len(),
        };
        let input = SweepInput {
            version: 1,
            strategy: Strategy::EmaCross,
            model: Strategy::EmaCross.model().to_owned(),
            bars,
            periods: vec![(2, 3), (2, 4)],
            qty_e9: 1_000_000_000,
            capital_micros: 1_000_000_000,
            fee_bps: 4,
        };
        let visited = Cell::new(0);
        let result = persist_sweep(&directory, &metadata, &input, || {
            visited.set(visited.get() + 1);
            visited.get() > input.bars.len() + 2
        })
        .unwrap();
        let saved: SweepResult =
            serde_json::from_slice(&fs::read(directory.join("result.json")).unwrap()).unwrap();
        assert!(result.cancelled && saved.cancelled);
        assert_eq!(saved.trials.len(), 1);
        assert_eq!(saved.trials[0].slow, 3);
        assert!(directory.join("trial-00.json").is_file());
        assert!(!directory.join("trial-01.json").exists());
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn forward_cancellation_retains_both_sides_of_completed_comparison() {
        let directory = std::env::temp_dir().join(format!(
            "avalon-forward-test-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&directory).unwrap();
        let bars: Vec<Bar> = (0..80)
            .map(|i| Bar {
                open_ns: i * 1_000_000_000,
                close_ns: (i + 1) * 1_000_000_000,
                open_e9: (100 + i % 7) * 1_000_000_000,
                close_e9: (100 + i % 5) * 1_000_000_000,
                high_e9: None,
                low_e9: None,
            })
            .collect();
        let context = ResearchContext {
            strategy: Strategy::EmaCross,
            symbol: "TEST".into(),
            source: "fixture".into(),
            timeframe: "1s".into(),
        };
        let metadata = SweepMetadata {
            id: "test".into(),
            context,
            saved_at_sec: 100,
            start_sec: 0,
            end_sec: 80,
            bar_count: bars.len(),
        };
        let schedule = Schedule {
            initial_training_bars: 24,
            embargo_bars: 6,
            forward_bars: 16,
            periods: vec![(2, 4)],
            baseline: Some((3, 6)),
        };
        let base = Params {
            strategy: Strategy::EmaCross,
            fast: 0,
            slow: 0,
            qty_e9: 1_000_000_000,
            capital_micros: 100_000_000,
            fee_bps: 4,
        };
        let outcome = persist_forward(&directory, &metadata, &bars, base, &schedule, || {
            directory.join("baseline-00.json").is_file()
        })
        .unwrap();
        let saved: SweepResult =
            serde_json::from_slice(&fs::read(directory.join("result.json")).unwrap()).unwrap();
        let comparison = saved.trials[0].forward.as_ref().unwrap();
        assert!(outcome.cancelled && saved.cancelled && saved.is_forward);
        assert_eq!(saved.trials.len(), 1);
        assert_eq!((comparison.start_sec, comparison.end_sec), (30, 46));
        let baseline = avalon_replay::backtest::run_trial(
            &bars[30..46],
            Params {
                fast: 3,
                slow: 6,
                ..base
            },
        )
        .unwrap();
        assert_eq!(
            comparison.baseline_pnl_micros,
            (baseline.ending_equity_micros.parse::<i128>().unwrap() - 100_000_000).to_string()
        );
        assert!(directory.join("trial-00.json").is_file());
        assert!(!directory.join("trial-01.json").exists());
        fs::remove_dir_all(directory).unwrap();
    }
}
