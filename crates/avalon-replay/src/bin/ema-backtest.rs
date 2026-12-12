//! Read a single bar-based research trial from stdin and write its report as JSON.
use avalon_replay::backtest::{Bar, Params, SweepInput, run_trial};
use avalon_replay::walk_forward::{Schedule, freeze_holdout, walk_forward};
use serde::Deserialize;
use std::io::{self, Write};
use std::path::Path;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TrialRequest {
    bars: Vec<Bar>,
    params: Params,
    walk_forward: Option<Schedule>,
    holdout_bars: Option<usize>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Request {
    Trial(TrialRequest),
    SavedSweep(SweepInput),
}

fn persist_json(
    path: &Path,
    value: &impl serde::Serialize,
) -> Result<(), Box<dyn std::error::Error>> {
    let temporary = path.with_extension("tmp");
    let file = std::fs::File::create(&temporary)?;
    let mut writer = io::BufWriter::new(file);
    serde_json::to_writer_pretty(&mut writer, value)?;
    writer.flush()?;
    writer.get_ref().sync_all()?;
    drop(writer);
    std::fs::rename(temporary, path)?;
    Ok(())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let final_directory = match args.next() {
        None => None,
        Some(flag) if flag == "--finalize-dir" => {
            Some(args.next().ok_or("Missing finalization directory")?)
        }
        _ => {
            return Err("Usage: ema-backtest [--finalize-dir new-directory] < request.json".into());
        }
    };
    if args.next().is_some() {
        return Err("Usage: ema-backtest [--finalize-dir new-directory] < request.json".into());
    }
    let request: Request = serde_json::from_reader(io::stdin().lock())?;
    let output = io::stdout().lock();
    let request = match request {
        Request::Trial(request) => request,
        Request::SavedSweep(input) if final_directory.is_none() => {
            let trials = input
                .candidates()?
                .map(|params| run_trial(&input.bars, params))
                .collect::<Result<Vec<_>, _>>()?;
            serde_json::to_writer_pretty(output, &trials)?;
            return Ok(());
        }
        Request::SavedSweep(_) => {
            return Err(
                "Use separate development data and a holdout schedule for finalization".into(),
            );
        }
    };
    match (request.walk_forward, request.holdout_bars, final_directory) {
        (Some(schedule), Some(holdout_bars), Some(directory)) => {
            let directory = Path::new(&directory);
            if directory.exists() {
                return Err("Finalization directory already exists".into());
            }
            let frozen = freeze_holdout(&request.bars, request.params, &schedule, holdout_bars)?;
            // Exclusive creation also prevents concurrent finalizers from scoring this experiment twice.
            std::fs::create_dir(directory)?;
            persist_json(&directory.join("selection.json"), frozen.selection())?;
            let report = frozen.score()?;
            persist_json(&directory.join("report.json"), &report)?;
            serde_json::to_writer_pretty(output, &report)?;
        }
        (Some(schedule), None, None) => serde_json::to_writer_pretty(
            output,
            &walk_forward(&request.bars, request.params, &schedule)?,
        )?,
        (None, None, None) => {
            serde_json::to_writer_pretty(output, &run_trial(&request.bars, request.params)?)?
        }
        _ => return Err("Finalizing a holdout requires walk_forward, holdout_bars and --finalize-dir new-directory".into()),
    }
    Ok(())
}
