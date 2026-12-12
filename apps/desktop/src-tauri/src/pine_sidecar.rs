//! The optional external QuantPad runner is an independent program. This module owns the host protocol.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::{AtomicBool, Ordering};

const MAX_SOURCE_BYTES: usize = 128 * 1024;
const MAX_BARS: usize = 5_000;
static ACTIVE: AtomicBool = AtomicBool::new(false);

struct ActiveRun;

impl Drop for ActiveRun {
    fn drop(&mut self) {
        ACTIVE.store(false, Ordering::Release);
    }
}

#[derive(Serialize)]
pub struct PineStatus {
    available: bool,
    message: String,
    can_configure: bool,
}

#[derive(Deserialize, Serialize)]
pub struct Overrides {
    #[serde(default)]
    inputs: serde_json::Map<String, Value>,
    #[serde(default)]
    props: serde_json::Map<String, Value>,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum PineRequest {
    Scan {
        source: String,
        overrides: Overrides,
    },
    #[serde(rename_all = "camelCase")]
    Run {
        source: String,
        symbol: String,
        timeframe: String,
        bar_ms: u64,
        symbol_info: serde_json::Map<String, Value>,
        overrides: Overrides,
        bars: Vec<[Value; 6]>,
    },
}

impl PineRequest {
    fn validate(&self) -> Result<(), String> {
        let source = match self {
            Self::Scan { source, .. } | Self::Run { source, .. } => source,
        };
        if source.trim().is_empty() || source.len() > MAX_SOURCE_BYTES {
            return Err("Enter a Pine script up to 128 KiB.".into());
        }
        if let Self::Run { bars, bar_ms, .. } = self {
            if bars.is_empty() || bars.len() > MAX_BARS || *bar_ms == 0 {
                return Err("Pine requires between 1 and 5,000 time-based bars.".into());
            }
            let mut previous = None;
            for row in bars {
                let timestamp = row[0].as_i64().ok_or("Invalid Pine bar timestamp")?;
                if timestamp <= 0
                    || previous.is_some_and(|time| timestamp <= time)
                    || row[1..].iter().any(|value| !value.is_number())
                {
                    return Err(
                        "Pine bars require numeric OHLCV values and ascending timestamps.".into(),
                    );
                }
                previous = Some(timestamp);
            }
        }
        Ok(())
    }
}

#[derive(Deserialize, Serialize)]
pub struct PineRunnerConfig {
    node: std::path::PathBuf,
    runner: std::path::PathBuf,
}

fn load_runner_config(path: &std::path::Path) -> Result<Option<PineRunnerConfig>, String> {
    match std::fs::read(path) {
        Ok(data) => serde_json::from_slice(&data)
            .map(Some)
            .map_err(|err| err.to_string()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

fn pine_status(setup: Result<(), String>) -> PineStatus {
    PineStatus {
        available: setup.is_ok(),
        message: setup
            .err()
            .unwrap_or_else(|| "External Pine runner configured.".into()),
        can_configure: cfg!(target_os = "macos"),
    }
}

#[tauri::command]
pub fn pine_sidecar_status(state: tauri::State<'_, crate::DesktopState>) -> PineStatus {
    let setup = load_runner_config(&state.data_dir.join("pine-runner.json"))
        .and_then(|config| platform::check(config.as_ref()));
    pine_status(setup)
}

#[tauri::command]
pub async fn configure_pine_sidecar(
    payload: PineRunnerConfig,
    state: tauri::State<'_, crate::DesktopState>,
) -> Result<PineStatus, String> {
    let directory = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        platform::check(Some(&payload))?;
        let data = serde_json::to_vec(&payload).map_err(|err| err.to_string())?;
        crate::save_local_file(&directory, "pine-runner.json", &data)?;
        Ok(pine_status(Ok(())))
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub async fn pine_sidecar_evaluate(
    payload: PineRequest,
    state: tauri::State<'_, crate::DesktopState>,
) -> Result<Value, String> {
    payload.validate()?;
    if ACTIVE.swap(true, Ordering::AcqRel) {
        return Err("A Pine evaluation is already running.".into());
    }
    let guard = ActiveRun;
    let config_path = state.data_dir.join("pine-runner.json");
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let config = load_runner_config(&config_path)?;
        platform::evaluate(payload, config.as_ref())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[derive(Serialize)]
pub struct SavedPineScript {
    name: String,
    source: String,
}

fn valid_script_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 80
        && name.trim() == name
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b" -_".contains(&b))
}

#[tauri::command]
pub async fn list_pine_scripts(
    state: tauri::State<'_, crate::DesktopState>,
) -> Result<Vec<SavedPineScript>, String> {
    let directory = state.data_dir.join("scripts").join("pine");
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        let entries = match std::fs::read_dir(directory) {
            Ok(entries) => entries,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(err) => return Err(err.to_string()),
        };
        let mut scripts = Vec::new();
        for entry in entries {
            let entry = entry.map_err(|err| err.to_string())?;
            if !entry.file_type().map_err(|err| err.to_string())?.is_file() {
                continue;
            }
            let path = entry.path();
            if path.extension().and_then(|name| name.to_str()) != Some("pine") {
                continue;
            }
            let name = path
                .file_stem()
                .and_then(|name| name.to_str())
                .unwrap_or_default();
            if !valid_script_name(name) {
                continue;
            }
            let mut source = String::new();
            let file = std::fs::File::open(&path).map_err(|err| err.to_string())?;
            if file
                .take(MAX_SOURCE_BYTES as u64 + 1)
                .read_to_string(&mut source)
                .is_ok()
                && source.len() <= MAX_SOURCE_BYTES
            {
                scripts.push(SavedPineScript {
                    name: name.to_owned(),
                    source,
                });
            }
        }
        scripts.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(scripts)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[derive(Deserialize)]
pub struct PineScriptDraft {
    name: String,
    source: String,
}

#[tauri::command]
pub async fn save_pine_script(
    payload: PineScriptDraft,
    state: tauri::State<'_, crate::DesktopState>,
) -> Result<(), String> {
    let PineScriptDraft { name, source } = payload;
    if !valid_script_name(&name) {
        return Err("Use a name up to 80 characters with letters, numbers, spaces, hyphens, or underscores.".into());
    }
    if source.trim().is_empty() || source.len() > MAX_SOURCE_BYTES {
        return Err("Enter a Pine script up to 128 KiB.".into());
    }
    let directory = state.data_dir.join("scripts").join("pine");
    tauri::async_runtime::spawn_blocking(move || {
        crate::save_local_file(&directory, &format!("{name}.pine"), source.as_bytes())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::{PineRequest, PineRunnerConfig, Value};

    pub fn check(_config: Option<&PineRunnerConfig>) -> Result<(), String> {
        Err("Pine requires a supported isolated runner. This platform is unavailable.".into())
    }

    pub fn evaluate(_: PineRequest, config: Option<&PineRunnerConfig>) -> Result<Value, String> {
        check(config)?;
        unreachable!()
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use super::{PineRequest, PineRunnerConfig, Value};
    use serde_json::json;
    use std::fs;
    use std::io::Read;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const LIMIT: u64 = 8 * 1024 * 1024;
    const TIMEOUT: Duration = Duration::from_secs(5);
    const SANDBOX: &str = "/usr/bin/sandbox-exec";
    const PROFILE: &str = r#"
        (version 1)
        (deny default)
        (allow process-exec (literal (param "NODE")))
        (allow sysctl-read)
        (allow file-read-metadata)
        (allow file-read* (literal "/") (literal (param "NODE")) (literal (param "RUNNER"))
            (literal (param "REQUEST")) (literal (param "BARS"))
            (subpath "/System/Library") (subpath "/usr/lib")
            (literal "/dev/urandom") (literal "/dev/random") (literal "/dev/null")
            (regex #"^/opt/homebrew/(opt|Cellar)/[^/]+(/[^/]+)?/lib/.*[.]dylib$"))
    "#;

    fn configured_file(name: &str, provided: Option<&Path>) -> Result<PathBuf, String> {
        let path = provided
            .map(Path::to_owned)
            .or_else(|| std::env::var_os(name).map(PathBuf::from))
            .ok_or_else(|| "Choose the Node executable and the bundled Pine runner.".to_owned())?;
        if !path.is_absolute() {
            return Err(format!("{name} must be an absolute path."));
        }
        let path = path
            .canonicalize()
            .map_err(|err| format!("{name}: {err}"))?;
        if !path.is_file() {
            return Err(format!("{name} must point to a file."));
        }
        Ok(path)
    }

    fn configuration(config: Option<&PineRunnerConfig>) -> Result<(PathBuf, PathBuf), String> {
        if !Path::new(SANDBOX).is_file() {
            return Err("The macOS process sandbox is unavailable.".into());
        }
        Ok((
            configured_file("AVALON_PINE_NODE", config.map(|paths| paths.node.as_path()))?,
            configured_file(
                "AVALON_PINE_RUNNER",
                config.map(|paths| paths.runner.as_path()),
            )?,
        ))
    }

    pub fn check(config: Option<&PineRunnerConfig>) -> Result<(), String> {
        configuration(config).map(|_| ())
    }

    pub fn evaluate(
        payload: PineRequest,
        config: Option<&PineRunnerConfig>,
    ) -> Result<Value, String> {
        let (node, runner) = configuration(config)?;
        let temp = tempfile::Builder::new()
            .prefix("avalon-pine-")
            .tempdir()
            .map_err(|err| err.to_string())?;
        let directory = temp.path().canonicalize().map_err(|err| err.to_string())?;
        let request = directory.join("request.json");
        let bars_path = directory.join("bars.json");
        let wire = match payload {
            PineRequest::Scan { source, overrides } => {
                json!({ "op": "scan", "source": source, "overrides": overrides })
            }
            PineRequest::Run {
                source,
                symbol,
                timeframe,
                bar_ms,
                symbol_info,
                overrides,
                bars,
            } => {
                fs::write(
                    &bars_path,
                    serde_json::to_vec(&bars).map_err(|err| err.to_string())?,
                )
                .map_err(|err| err.to_string())?;
                json!({
                    "op": "run", "source": source, "symbol": symbol, "timeframe": timeframe, "barMs": bar_ms,
                    "symbolInfo": symbol_info, "overrides": overrides, "barsFile": bars_path,
                    "displayStartMs": null, "windowed": false
                })
            }
        };
        fs::write(
            &request,
            serde_json::to_vec(&wire).map_err(|err| err.to_string())?,
        )
        .map_err(|err| err.to_string())?;
        invoke(&node, &runner, &request, &bars_path, TIMEOUT)
    }

    fn invoke(
        node: &Path,
        runner: &Path,
        request: &Path,
        bars: &Path,
        timeout: Duration,
    ) -> Result<Value, String> {
        let mut child = Command::new(SANDBOX)
            .env_clear()
            .env("OPENSSL_CONF", "/dev/null")
            .arg("-p")
            .arg(PROFILE)
            .arg("-D")
            .arg(parameter("NODE", node))
            .arg("-D")
            .arg(parameter("RUNNER", runner))
            .arg("-D")
            .arg(parameter("REQUEST", request))
            .arg("-D")
            .arg(parameter("BARS", bars))
            .arg(node)
            .args(["--max-old-space-size=256", "--permission"])
            .arg(permit_read(runner))
            .arg(permit_read(request))
            .arg(permit_read(bars))
            .arg(runner)
            .arg(request)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(if cfg!(test) {
                Stdio::inherit()
            } else {
                Stdio::null()
            })
            .spawn()
            .map_err(|err| format!("Could not start isolated Pine runner: {err}"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or("Pine runner stdout unavailable")?;
        let reader = std::thread::spawn(move || {
            let mut output = Vec::new();
            stdout
                .take(LIMIT + 1)
                .read_to_end(&mut output)
                .map(|_| output)
        });
        let started = Instant::now();
        let status = loop {
            match child.try_wait() {
                Ok(Some(status)) => break status,
                Ok(None) if started.elapsed() < timeout => {
                    std::thread::sleep(Duration::from_millis(10))
                }
                state => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(match state {
                        Ok(None) => "Pine runner exceeded its time limit.".into(),
                        Err(err) => err.to_string(),
                        _ => unreachable!(),
                    });
                }
            }
        };
        let bytes = reader
            .join()
            .map_err(|_| "Pine output reader failed")?
            .map_err(|err| err.to_string())?;
        if bytes.len() as u64 > LIMIT {
            return Err("Pine output exceeded 8 MiB.".into());
        }
        if !status.success() {
            return Err(format!(
                "The isolated Pine runner exited with {status}. Check the Node and runner paths."
            ));
        }
        let message: Value = serde_json::from_slice(&bytes)
            .map_err(|err| format!("Invalid Pine response: {err}"))?;
        match message.get("ok").and_then(Value::as_bool) {
            Some(true) => message
                .get("result")
                .cloned()
                .ok_or_else(|| "Missing Pine runner result".into()),
            Some(false) => Err(message["error"]["message"]
                .as_str()
                .unwrap_or("Pine evaluation failed")
                .chars()
                .take(2_000)
                .collect()),
            None => Err("Invalid Pine response envelope".into()),
        }
    }

    fn parameter(name: &str, path: &Path) -> std::ffi::OsString {
        let mut arg = std::ffi::OsString::from(format!("{name}="));
        arg.push(path);
        arg
    }

    fn permit_read(path: &Path) -> std::ffi::OsString {
        let mut prefix = std::ffi::OsString::from("--allow-fs-read=");
        prefix.push(path);
        prefix
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn isolated_runner_reads_its_request_and_stops_at_deadline() {
            let Ok(node) = std::env::var("AVALON_TEST_PINE_NODE") else {
                return;
            };
            let node = Path::new(&node).canonicalize().unwrap();
            let temp = tempfile::tempdir().unwrap();
            let dir = temp.path().canonicalize().unwrap();
            let request = dir.join("request.json");
            let bars = dir.join("bars.json");
            let fixture = dir.join("fixture.mjs");
            fs::write(&request, r#"{"period":14}"#).unwrap();
            fs::write(
                &fixture,
                r#"
                import { readFileSync } from 'node:fs';
                const result = JSON.parse(readFileSync(process.argv[2], 'utf8'));
                process.stdout.write(JSON.stringify({ok:true,result}));
            "#,
            )
            .unwrap();
            assert_eq!(
                invoke(&node, &fixture, &request, &bars, TIMEOUT).unwrap()["period"],
                14
            );
            fs::write(&fixture, "setTimeout(() => {}, 10_000);").unwrap();
            let stopped = invoke(&node, &fixture, &request, &bars, Duration::from_millis(250));
            assert!(stopped.unwrap_err().contains("time limit"));
        }

        #[test]
        fn published_runner_scans_and_plots_real_pine() {
            let (Ok(node), Ok(runner)) = (
                std::env::var("AVALON_TEST_PINE_NODE"),
                std::env::var("AVALON_TEST_PINE_RUNNER"),
            ) else {
                return;
            };
            let node = Path::new(&node).canonicalize().unwrap();
            let runner = Path::new(&runner).canonicalize().unwrap();
            let temp = tempfile::tempdir().unwrap();
            let directory = temp.path().canonicalize().unwrap();
            let request = directory.join("request.json");
            let bars_path = directory.join("bars.json");
            let program = r#"//@version=6
indicator("Avalon fixture", overlay=true)
length = input.int(5, "Length")
a = plot(ta.sma(close, length))
b = plot(ta.ema(close, length))
fill(a, b, color.new(color.blue, 80))
hline(100)
"#;
            let overrides = json!({"inputs":{},"props":{}});
            fs::write(
                &request,
                json!({ "op": "scan", "source": program, "overrides": overrides }).to_string(),
            )
            .unwrap();
            let scan = invoke(&node, &runner, &request, &bars_path, TIMEOUT).unwrap();
            assert_eq!(scan["schema"]["inputs"][0]["title"], "Length");
            let bars: Vec<_> = (0..5000)
                .map(|i| {
                    let price = 100 + i % 20;
                    json!([
                        1_700_000_000_000u64 + i * 60_000,
                        price,
                        price + 2,
                        price - 1,
                        price + 1,
                        10
                    ])
                })
                .collect();
            fs::write(&bars_path, serde_json::to_vec(&bars).unwrap()).unwrap();
            fs::write(&request, json!({
                "op": "run", "source": program, "symbol": "TEST", "timeframe": "1", "barMs": 60000,
                "overrides": overrides, "barsFile": bars_path, "windowed": false, "displayStartMs": null,
                "symbolInfo": {"ticker":"TEST","tickerid":"TEST","timezone":"Etc/UTC","mintick":1}
            }).to_string()).unwrap();
            let started = Instant::now();
            let result = invoke(&node, &runner, &request, &bars_path, TIMEOUT).unwrap();
            println!(
                "Published Pine runner, 5,000 bars end-to-end: {} ms",
                started.elapsed().as_millis()
            );
            assert_eq!(result["visuals"]["overlays"].as_array().unwrap().len(), 2);
            assert_eq!(result["visuals"]["hlines"].as_array().unwrap().len(), 1);
            assert_eq!(result["visuals"]["fills"].as_array().unwrap().len(), 1);
        }
    }
}
