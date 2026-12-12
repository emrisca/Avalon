use serde::Serialize;
use std::{
    collections::VecDeque,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
};
use tauri::{AppHandle, Manager, State};

type Logs = Arc<Mutex<VecDeque<String>>>;

#[derive(Default)]
pub struct McptServerState {
    child: Mutex<Option<Child>>,
    logs: Logs,
}

#[derive(Serialize)]
pub struct ServerLogs {
    running: bool,
    lines: Vec<String>,
}

fn research_root(home: PathBuf) -> Result<PathBuf, String> {
    let developer_checkout =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../avalon-shadow");
    [
        home.join("Documents/Obsidian/avalon-shadow"),
        developer_checkout,
    ]
    .into_iter()
    .find(|directory| directory.join("research/mcpt/server.py").is_file())
    .ok_or_else(|| "Could not find research/mcpt/server.py in the avalon-shadow checkout.".into())
}

fn drain_logs(pipe: impl Read + Send + 'static, label: &'static str, logs: Logs) {
    thread::spawn(move || {
        for line in BufReader::new(pipe).lines().map_while(Result::ok) {
            let Ok(mut lines) = logs.lock() else { break };
            if lines.len() >= 80 {
                lines.pop_front();
            }
            lines.push_back(format!("{label} {line}"));
        }
    });
}

#[tauri::command]
pub fn start_mcpt_server(app: AppHandle, state: State<'_, McptServerState>) -> Result<u32, String> {
    state.start(app.path().home_dir().map_err(|error| error.to_string())?)
}

impl McptServerState {
    fn start(&self, home: PathBuf) -> Result<u32, String> {
        let mut slot = self.child.lock().map_err(|error| error.to_string())?;
        if let Some(child) = slot.as_mut()
            && child
                .try_wait()
                .map_err(|error| error.to_string())?
                .is_none()
        {
            return Ok(child.id());
        }
        let root = research_root(home)?;
        let venv_python = root.join(if cfg!(windows) {
            ".venv-mcpt/Scripts/python.exe"
        } else {
            ".venv-mcpt/bin/python"
        });
        let python = if venv_python.is_file() {
            venv_python
        } else {
            PathBuf::from("python3")
        };
        self.logs.lock().map_err(|error| error.to_string())?.clear();
        let mut command = Command::new(python);
        command
            .current_dir(root)
            .args([
                "-u",
                "-m",
                "uvicorn",
                "research.mcpt.server:app",
                "--host",
                "127.0.0.1",
                "--port",
                "8765",
                "--timeout-graceful-shutdown",
                "1",
            ])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        let mut child = command
            .spawn()
            .map_err(|error| format!("Could not start MCPT: {error}"))?;
        if let Some(stdout) = child.stdout.take() {
            drain_logs(stdout, "stdout", Arc::clone(&self.logs));
        }
        if let Some(stderr) = child.stderr.take() {
            drain_logs(stderr, "stderr", Arc::clone(&self.logs));
        }
        let pid = child.id();
        *slot = Some(child);
        Ok(pid)
    }
}

#[tauri::command]
pub fn mcpt_server_logs(state: State<'_, McptServerState>) -> Result<ServerLogs, String> {
    let mut slot = state.child.lock().map_err(|error| error.to_string())?;
    let running = match slot.as_mut() {
        Some(child) => child
            .try_wait()
            .map_err(|error| error.to_string())?
            .is_none(),
        None => false,
    };
    let lines = state
        .logs
        .lock()
        .map_err(|error| error.to_string())?
        .iter()
        .cloned()
        .collect();
    Ok(ServerLogs { running, lines })
}

impl McptServerState {
    pub fn stop(&self) -> Result<(), String> {
        let mut slot = self.child.lock().map_err(|error| error.to_string())?;
        let Some(child) = slot.as_mut() else {
            return Ok(());
        };
        if child
            .try_wait()
            .map_err(|error| error.to_string())?
            .is_none()
        {
            stop_tree(child);
        }
        child.wait().map_err(|error| error.to_string())?;
        *slot = None;
        Ok(())
    }
}

#[tauri::command]
pub fn stop_mcpt_server(state: State<'_, McptServerState>) -> Result<(), String> {
    state.stop()
}

#[cfg(unix)]
fn stop_tree(child: &mut Child) {
    use std::time::{Duration, Instant};
    let pid = child.id();
    let signal = |name: &str, target: &str| {
        let _ = Command::new("/bin/kill")
            .args([name, "--", target])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    };
    // Give Uvicorn time to join workers before killing the process group.
    signal("-TERM", &pid.to_string());
    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) {
        thread::sleep(Duration::from_millis(40));
    }
    signal("-KILL", &format!("-{pid}"));
    let _ = child.kill();
}

#[cfg(windows)]
fn stop_tree(child: &mut Child) {
    use std::os::windows::process::CommandExt;
    let _ = Command::new("taskkill.exe")
        .args(["/PID", &child.id().to_string(), "/T", "/F"])
        .creation_flags(0x08000000)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
    let _ = child.kill();
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        fs,
        os::unix::fs::PermissionsExt,
        time::{Duration, Instant},
    };

    #[test]
    fn launches_one_child_captures_logs_and_stops_its_worker() {
        let home = tempfile::tempdir().unwrap();
        let project = home.path().join("Documents/Obsidian/avalon-shadow");
        let module = project.join("research/mcpt");
        fs::create_dir_all(&module).unwrap();
        fs::write(module.join("server.py"), "").unwrap();
        let bin = project.join(".venv-mcpt/bin");
        fs::create_dir_all(&bin).unwrap();
        let python = bin.join("python");
        fs::write(
            &python,
            "#!/bin/sh\nsleep 30 &\nworker=$!\ntrap 'kill \"$worker\"; wait \"$worker\"; exit 0' TERM\necho \"$worker\"\nwait \"$worker\"\n",
        ).unwrap();
        fs::set_permissions(&python, fs::Permissions::from_mode(0o700)).unwrap();

        let state = McptServerState::default();
        let home = home.path().to_path_buf();
        let pid = state.start(home.clone()).unwrap();
        assert_eq!(state.start(home).unwrap(), pid);
        let deadline = Instant::now() + Duration::from_secs(3);
        let worker = loop {
            if let Some(line) = state.logs.lock().unwrap().front() {
                break line.strip_prefix("stdout ").unwrap().to_owned();
            }
            if Instant::now() >= deadline {
                state.stop().unwrap();
                panic!("Worker PID was not captured from stdout");
            }
            thread::sleep(Duration::from_millis(20));
        };

        state.stop().unwrap();
        assert!(state.child.lock().unwrap().is_none());
        for process in [pid.to_string(), worker] {
            let alive = Command::new("/bin/kill")
                .args(["-0", "--", &process])
                .stderr(Stdio::null())
                .status()
                .unwrap()
                .success();
            assert!(!alive, "MCPT child or worker {process} survived shutdown");
        }
    }
}
