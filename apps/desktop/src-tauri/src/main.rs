#![deny(unsafe_code)]
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod live_desk;
mod mcpt_server;
mod pine_sidecar;
mod research;
mod mobile_server;
mod updater;

use avalon_app::{
    AvalonRuntime, BootConfig, MarketDataStatusDto, PaperAccountSnapshotDto, PaperOrderSubmission,
};
use avalon_core::ResolvedSetting;
use avalon_ipc::{WorkspacePatch, WorkspacePatchResult, WorkspaceState};
use avalon_replay::{ReplayControlAction, ReplayStatusSnapshot};
use avalon_studies::{StudyRunRequest, StudyRunResponse};
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use tauri::{Manager, PhysicalPosition, PhysicalSize, RunEvent, State, WindowEvent};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SettingOverridePayload {
    key: String,
    value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SettingResetPayload {
    key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct WorkspaceExportPayload {
    name: String,
    symbol: String,
    timeframe: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct UiReadyPayload {
    first_paint_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct MarketDataSourcePayload {
    source: String,
    symbol: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VestRestRequestPayload {
    endpoint: String,
    query: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SendAlertEmailRequest {
    config: Option<avalon_ingest::AlertEmailConfig>,
    payload: avalon_ingest::AlertEmailPayload,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SendAlertPhoneRequest {
    config: Option<avalon_ingest::AlertPhoneConfig>,
    payload: avalon_ingest::AlertPhonePayload,
}

const WINDOW_STATE_FILE: &str = "window_state.json";
const USER_PREFS_FILE: &str = "user_prefs.json";
const USER_PREFS_BAK_FILE: &str = "user_prefs.json.bak";
const MIN_SAVED_WIDTH: u32 = 320;
const MIN_SAVED_HEIGHT: u32 = 240;

fn user_prefs_path(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join(USER_PREFS_FILE)
}

fn load_user_prefs_from_dir(
    data_dir: &std::path::Path,
) -> std::collections::BTreeMap<String, String> {
    let primary = user_prefs_path(data_dir);
    let backup = data_dir.join(USER_PREFS_BAK_FILE);
    for candidate in [&primary, &backup] {
        if let Ok(raw) = std::fs::read_to_string(candidate)
            && let Ok(map) =
                serde_json::from_str::<std::collections::BTreeMap<String, String>>(&raw)
        {
            return map;
        }
    }
    std::collections::BTreeMap::new()
}

fn save_user_prefs_to_dir(
    data_dir: &std::path::Path,
    entries: &std::collections::BTreeMap<String, String>,
) -> std::io::Result<()> {
    std::fs::create_dir_all(data_dir)?;
    let path = user_prefs_path(data_dir);
    let bak = data_dir.join(USER_PREFS_BAK_FILE);
    let tmp = data_dir.join(format!("{USER_PREFS_FILE}.tmp"));
    let json = serde_json::to_string_pretty(entries)
        .map_err(|err| std::io::Error::other(err.to_string()))?;
    std::fs::write(&tmp, &json)?;
    if path.exists() {
        let _ = std::fs::copy(&path, &bak);
    }
    #[cfg(target_os = "windows")]
    if path.exists() {
        let _ = std::fs::remove_file(&path);
    }
    std::fs::rename(&tmp, &path)?;
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct SavedWindowState {
    width: u32,
    height: u32,
    x: i32,
    y: i32,
    #[serde(default)]
    maximized: bool,
    #[serde(default)]
    fullscreen: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct MonitorRect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct RestoredGeometry {
    width: u32,
    height: u32,
    x: i32,
    y: i32,
}

fn window_state_path(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join(WINDOW_STATE_FILE)
}

fn load_window_state(data_dir: &std::path::Path) -> Option<SavedWindowState> {
    let raw = std::fs::read_to_string(window_state_path(data_dir)).ok()?;
    let parsed: SavedWindowState = serde_json::from_str(&raw).ok()?;
    if parsed.width < MIN_SAVED_WIDTH || parsed.height < MIN_SAVED_HEIGHT {
        return None;
    }
    Some(parsed)
}

fn save_window_state(data_dir: &std::path::Path, state: SavedWindowState) -> std::io::Result<()> {
    if state.width < MIN_SAVED_WIDTH || state.height < MIN_SAVED_HEIGHT {
        return Ok(());
    }
    std::fs::create_dir_all(data_dir)?;
    let path = window_state_path(data_dir);
    let tmp = data_dir.join(format!("{WINDOW_STATE_FILE}.tmp"));
    let json = serde_json::to_string_pretty(&state)
        .map_err(|err| std::io::Error::other(err.to_string()))?;
    std::fs::write(&tmp, json)?;
    std::fs::rename(&tmp, &path)?;
    Ok(())
}

fn overlap_extent(a_start: i64, a_len: u32, b_start: i64, b_len: u32) -> i64 {
    let a_end = a_start + i64::from(a_len);
    let b_end = b_start + i64::from(b_len);
    (a_end.min(b_end) - a_start.max(b_start)).max(0)
}

fn resolve_restored_geometry(
    saved: SavedWindowState,
    monitors: &[MonitorRect],
) -> RestoredGeometry {
    if monitors.is_empty() {
        return RestoredGeometry {
            width: saved.width,
            height: saved.height,
            x: saved.x,
            y: saved.y,
        };
    }

    // Pick the monitor with the largest visible intersection with the saved window rect.
    let mut best_monitor: Option<MonitorRect> = None;
    let mut best_area: i64 = 0;
    for &mon in monitors {
        let ox = overlap_extent(i64::from(saved.x), saved.width, i64::from(mon.x), mon.width);
        let oy = overlap_extent(
            i64::from(saved.y),
            saved.height,
            i64::from(mon.y),
            mon.height,
        );
        if ox >= 100 && oy >= 60 {
            let area = ox.saturating_mul(oy);
            if area > best_area {
                best_area = area;
                best_monitor = Some(mon);
            }
        }
    }

    if let Some(mon) = best_monitor {
        let width = saved
            .width
            .min(mon.width)
            .max(MIN_SAVED_WIDTH.min(mon.width));
        let height = saved
            .height
            .min(mon.height)
            .max(MIN_SAVED_HEIGHT.min(mon.height));
        // Keep the top-left inside a reachable band on the matched monitor.
        let max_x = mon.x.saturating_add(mon.width.saturating_sub(100) as i32);
        let min_x = mon.x.saturating_sub(width.saturating_sub(100) as i32);
        let max_y = mon.y.saturating_add(mon.height.saturating_sub(60) as i32);
        let x = saved.x.clamp(min_x, max_x);
        let y = saved.y.clamp(mon.y, max_y);
        RestoredGeometry {
            width,
            height,
            x,
            y,
        }
    } else {
        // Saved display was disconnected: preserve size (clamped to primary) and center on it.
        let primary = monitors[0];
        let width = saved
            .width
            .min(primary.width)
            .max(MIN_SAVED_WIDTH.min(primary.width));
        let height = saved
            .height
            .min(primary.height)
            .max(MIN_SAVED_HEIGHT.min(primary.height));
        let x = primary
            .x
            .saturating_add((primary.width.saturating_sub(width) / 2) as i32);
        let y = primary
            .y
            .saturating_add((primary.height.saturating_sub(height) / 2) as i32);
        RestoredGeometry {
            width,
            height,
            x,
            y,
        }
    }
}

fn capture_window_state(
    window: &tauri::WebviewWindow,
    previous: Option<SavedWindowState>,
) -> Option<SavedWindowState> {
    if window.is_minimized().unwrap_or(false) {
        return previous;
    }
    let fullscreen = window.is_fullscreen().unwrap_or(false);
    let maximized = window.is_maximized().unwrap_or(false);
    let size = window.inner_size().ok()?;
    let pos = window.outer_position().ok()?;

    if size.width < MIN_SAVED_WIDTH || size.height < MIN_SAVED_HEIGHT {
        return previous;
    }

    if fullscreen {
        let base = previous.unwrap_or(SavedWindowState {
            width: size.width,
            height: size.height,
            x: pos.x,
            y: pos.y,
            maximized: false,
            fullscreen: true,
        });
        return Some(SavedWindowState {
            fullscreen: true,
            maximized: false,
            ..base
        });
    }

    #[cfg(not(target_os = "macos"))]
    if maximized {
        let base = previous.unwrap_or(SavedWindowState {
            width: size.width,
            height: size.height,
            x: pos.x,
            y: pos.y,
            maximized: true,
            fullscreen: false,
        });
        return Some(SavedWindowState {
            maximized: true,
            fullscreen: false,
            ..base
        });
    }

    Some(SavedWindowState {
        width: size.width,
        height: size.height,
        x: pos.x,
        y: pos.y,
        maximized,
        fullscreen: false,
    })
}

fn restore_saved_window_geometry(window: &tauri::WebviewWindow, saved: SavedWindowState) {
    let monitors: Vec<MonitorRect> = window
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .map(|m| {
            let p = m.position();
            let s = m.size();
            MonitorRect {
                x: p.x,
                y: p.y,
                width: s.width,
                height: s.height,
            }
        })
        .collect();
    let geo = resolve_restored_geometry(saved, &monitors);
    // Set size BEFORE position: on macOS `setContentSize` anchors bottom-left,
    // so applying `set_position` second locks the exact saved top-left corner.
    let _ = window.set_size(PhysicalSize::new(geo.width, geo.height));
    let _ = window.set_position(PhysicalPosition::new(geo.x, geo.y));
}

struct DesktopState {
    runtime: Arc<Mutex<AvalonRuntime>>,
    mobile_server: mobile_server::MobileServerController,
    data_dir: PathBuf,
    boot_instant: Instant,
    ready_logged: AtomicBool,
    window_revealed: AtomicBool,
    traffic_lights_visible: AtomicBool,
    pending_fullscreen: AtomicBool,
    pending_maximize: AtomicBool,
    last_window_state: Mutex<Option<SavedWindowState>>,
    last_saved_at: Mutex<Option<Instant>>,
}

impl DesktopState {
    fn new(data_dir: PathBuf) -> Result<Self, String> {
        let runtime = AvalonRuntime::boot_offline_with_data_dir(&data_dir)?;
        let initial_window_state = load_window_state(&data_dir);
        let pending_fullscreen = initial_window_state.is_some_and(|s| s.fullscreen);
        #[cfg(not(target_os = "macos"))]
        let pending_maximize = initial_window_state.is_some_and(|s| s.maximized && !s.fullscreen);
        #[cfg(target_os = "macos")]
        let pending_maximize = false;

        Ok(Self {
            runtime: Arc::new(Mutex::new(runtime)),
            mobile_server: mobile_server::MobileServerController::new(),
            data_dir,
            boot_instant: Instant::now(),
            ready_logged: AtomicBool::new(false),
            window_revealed: AtomicBool::new(false),
            traffic_lights_visible: AtomicBool::new(false),
            pending_fullscreen: AtomicBool::new(pending_fullscreen),
            pending_maximize: AtomicBool::new(pending_maximize),
            last_window_state: Mutex::new(initial_window_state),
            last_saved_at: Mutex::new(None),
        })
    }

    fn record_window_state(&self, window: &tauri::WebviewWindow, flush_now: bool) {
        if !self.window_revealed.load(Ordering::SeqCst) {
            return;
        }
        let next = {
            let mut guard = self.last_window_state.lock().expect("window state lock");
            let captured = capture_window_state(window, *guard);
            if let Some(s) = captured {
                *guard = Some(s);
            }
            *guard
        };
        if let Some(state_to_save) = next {
            self.maybe_persist_window_state(state_to_save, flush_now);
        }
    }

    fn flush_cached_window_state(&self) {
        let cached = *self.last_window_state.lock().expect("window state lock");
        if let Some(state_to_save) = cached {
            let _ = save_window_state(&self.data_dir, state_to_save);
        }
    }

    fn maybe_persist_window_state(&self, state: SavedWindowState, force: bool) {
        if !force {
            let mut last = self.last_saved_at.lock().expect("last_saved_at lock");
            if let Some(prev) = *last
                && prev.elapsed() < std::time::Duration::from_millis(250)
            {
                return;
            }
            *last = Some(Instant::now());
        } else {
            let mut last = self.last_saved_at.lock().expect("last_saved_at lock");
            *last = Some(Instant::now());
        }
        let _ = save_window_state(&self.data_dir, state);
    }
}

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
fn apply_macos_traffic_lights_visibility(window: &tauri::WebviewWindow, visible: bool) {
    let win = window.clone();
    let _ = window.run_on_main_thread(move || {
        use objc2_app_kit::{NSWindow, NSWindowButton};

        if let Ok(raw_ns_window) = win.ns_window() {
            if raw_ns_window.is_null() {
                return;
            }
            // SAFETY: Tauri's `ns_window()` returns a valid `NSWindow` pointer owned by the
            // live `WebviewWindow`, and we are executing on the macOS AppKit main thread.
            let ns_window = unsafe { &*(raw_ns_window as *const NSWindow) };
            for button_kind in [
                NSWindowButton::CloseButton,
                NSWindowButton::MiniaturizeButton,
                NSWindowButton::ZoomButton,
            ] {
                if let Some(button) = ns_window.standardWindowButton(button_kind) {
                    button.setHidden(!visible);
                }
            }
        }
    });
}

#[cfg(not(target_os = "macos"))]
fn apply_macos_traffic_lights_visibility(_window: &tauri::WebviewWindow, _visible: bool) {}

fn now_ns() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0)
}

#[tauri::command]
fn get_boot_config(state: State<'_, DesktopState>) -> BootConfig {
    let rt = state.runtime.lock().expect("runtime lock");
    rt.config.clone()
}

#[tauri::command]
fn get_workspace_state(state: State<'_, DesktopState>) -> WorkspaceState {
    let rt = state.runtime.lock().expect("runtime lock");
    rt.workspace_hub.snapshot()
}

#[tauri::command]
fn apply_workspace_patch(
    state: State<'_, DesktopState>,
    payload: WorkspacePatch,
) -> WorkspacePatchResult {
    let mut rt = state.runtime.lock().expect("runtime lock");
    rt.apply_workspace_patch(payload)
}

#[tauri::command]
fn get_paper_account(state: State<'_, DesktopState>) -> PaperAccountSnapshotDto {
    let rt = state.runtime.lock().expect("runtime lock");
    rt.paper_account_snapshot()
}

#[tauri::command]
fn submit_paper_order(
    state: State<'_, DesktopState>,
    payload: PaperOrderSubmission,
) -> Result<PaperAccountSnapshotDto, String> {
    let mut rt = state.runtime.lock().expect("runtime lock");
    rt.submit_paper_order(payload, now_ns() as i64)
}

#[tauri::command]
fn kill_switch_cancel_all(
    state: State<'_, DesktopState>,
) -> Result<PaperAccountSnapshotDto, String> {
    let mut rt = state.runtime.lock().expect("runtime lock");
    rt.kill_switch_cancel_all(now_ns() as i64)
}

#[tauri::command]
async fn run_study(
    state: State<'_, DesktopState>,
    payload: StudyRunRequest,
) -> Result<StudyRunResponse, String> {
    let pool = state
        .runtime
        .lock()
        .map_err(|err| err.to_string())?
        .study_pool
        .clone();
    tauri::async_runtime::spawn_blocking(move || {
        avalon_studies::evaluate_study_request(&pool, &payload)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
fn get_replay_status(state: State<'_, DesktopState>) -> ReplayStatusSnapshot {
    let rt = state.runtime.lock().expect("runtime lock");
    rt.replay_status()
}

#[tauri::command]
fn control_replay(
    state: State<'_, DesktopState>,
    payload: ReplayControlAction,
) -> ReplayStatusSnapshot {
    let mut rt = state.runtime.lock().expect("runtime lock");
    rt.control_replay(payload)
}

#[tauri::command]
fn get_settings_cascade(state: State<'_, DesktopState>) -> Vec<ResolvedSetting> {
    let rt = state.runtime.lock().expect("runtime lock");
    rt.resolved_settings()
}

#[tauri::command]
fn update_setting_override(
    state: State<'_, DesktopState>,
    payload: SettingOverridePayload,
) -> Result<Vec<ResolvedSetting>, String> {
    let mut rt = state.runtime.lock().expect("runtime lock");
    rt.set_setting_override(payload.key, payload.value)
}

#[tauri::command]
fn reset_setting_override(
    state: State<'_, DesktopState>,
    payload: SettingResetPayload,
) -> Vec<ResolvedSetting> {
    let mut rt = state.runtime.lock().expect("runtime lock");
    rt.reset_setting_override(&payload.key)
}

#[tauri::command]
fn export_workspace_toml(
    state: State<'_, DesktopState>,
    payload: WorkspaceExportPayload,
) -> String {
    let rt = state.runtime.lock().expect("runtime lock");
    rt.export_workspace_toml(&payload.name, &payload.symbol, &payload.timeframe)
}

/// Switch active market data source (`paper_sim`, `kraken_ws_v2`, `coinbase_ws`) & symbol.
/// Live WebSocket feeds connect ONLY after explicit invocation here (SV-01 offline boot invariant).
/// Async so stopping a prior WS worker never blocks the main UI thread.
#[tauri::command]
async fn set_market_data_source(
    state: State<'_, DesktopState>,
    payload: MarketDataSourcePayload,
) -> Result<MarketDataStatusDto, String> {
    let mut rt = state.runtime.lock().expect("runtime lock");
    rt.set_market_data_source(&payload.source, &payload.symbol)
}

#[tauri::command]
fn get_market_data_status(state: State<'_, DesktopState>) -> MarketDataStatusDto {
    let rt = state.runtime.lock().expect("runtime lock");
    rt.get_market_data_status()
}

/// Proxy Vest Markets public REST endpoints through Rust (`xrestservermm: restserver0`, no CORS).
/// Runs off the main UI thread via `spawn_blocking` so periodic ticker/depth/klines fetches never hitch the UI.
#[tauri::command]
async fn vest_rest_request(payload: VestRestRequestPayload) -> Result<serde_json::Value, String> {
    let endpoint = payload.endpoint;
    let query = payload.query;
    tauri::async_runtime::spawn_blocking(move || {
        avalon_ingest::fetch_vest_rest_json(&endpoint, query.as_deref())
    })
    .await
    .map_err(|e| format!("vest_rest_request join error: {e}"))?
}

#[tauri::command]
fn load_alert_email_config(state: State<'_, DesktopState>) -> avalon_ingest::AlertEmailConfig {
    avalon_ingest::load_alert_email_config(&state.data_dir)
}

#[tauri::command]
fn save_alert_email_config(
    state: State<'_, DesktopState>,
    payload: avalon_ingest::AlertEmailConfig,
) -> Result<(), String> {
    avalon_ingest::save_alert_email_config(&state.data_dir, &payload)
}

#[tauri::command]
async fn send_alert_email(
    state: State<'_, DesktopState>,
    payload: SendAlertEmailRequest,
) -> Result<avalon_ingest::AlertEmailSendResult, String> {
    let cfg = payload
        .config
        .unwrap_or_else(|| avalon_ingest::load_alert_email_config(&state.data_dir));
    let alert_payload = payload.payload;
    tauri::async_runtime::spawn_blocking(move || {
        avalon_ingest::dispatch_alert_email(&cfg, &alert_payload, None)
    })
    .await
    .map_err(|e| format!("send_alert_email join error: {e}"))?
}

#[tauri::command]
fn load_user_prefs(state: State<'_, DesktopState>) -> std::collections::BTreeMap<String, String> {
    load_user_prefs_from_dir(&state.data_dir)
}

#[tauri::command]
fn save_user_prefs(
    state: State<'_, DesktopState>,
    entries: std::collections::BTreeMap<String, String>,
) -> Result<(), String> {
    save_user_prefs_to_dir(&state.data_dir, &entries).map_err(|err| err.to_string())
}

#[tauri::command]
fn load_alert_phone_config(state: State<'_, DesktopState>) -> avalon_ingest::AlertPhoneConfig {
    avalon_ingest::load_alert_phone_config(&state.data_dir)
}

#[tauri::command]
fn save_alert_phone_config(
    state: State<'_, DesktopState>,
    payload: avalon_ingest::AlertPhoneConfig,
) -> Result<(), String> {
    avalon_ingest::save_alert_phone_config(&state.data_dir, &payload)
}

#[tauri::command]
async fn send_alert_phone(
    state: State<'_, DesktopState>,
    payload: SendAlertPhoneRequest,
) -> Result<avalon_ingest::AlertPhoneSendResult, String> {
    let cfg = payload
        .config
        .unwrap_or_else(|| avalon_ingest::load_alert_phone_config(&state.data_dir));
    avalon_ingest::dispatch_alert_phone_async(&cfg, &payload.payload, None).await
}

#[derive(Debug, Serialize)]
struct CliAssistantStatusDto {
    agy_installed: bool,
    agy_path: Option<String>,
    agy_version: Option<String>,
    codex_installed: bool,
    codex_path: Option<String>,
    codex_version: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CliLoginRequestDto {
    provider: String,
    binary_override: Option<String>,
}

#[derive(Debug, Deserialize)]
struct CliAssistantRequestDto {
    provider: String,
    prompt: String,
    binary_override: Option<String>,
    model: Option<String>,
}

#[derive(Debug, Serialize)]
struct CliAssistantResponseDto {
    reply: String,
    provider: String,
    duration_ms: u64,
}

fn cli_search_paths() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(path_env) = std::env::var("PATH") {
        dirs.extend(std::env::split_paths(&path_env));
    }
    #[cfg(target_os = "macos")]
    {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    if let Ok(home) = std::env::var("HOME") {
        let h = PathBuf::from(home);
        dirs.push(h.join(".local/bin"));
        dirs.push(h.join(".npm-global/bin"));
        dirs.push(h.join(".volta/bin"));
        dirs.push(h.join(".nvm/current/bin"));
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            dirs.push(PathBuf::from(appdata).join("npm"));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            dirs.push(PathBuf::from(local).join("Programs"));
        }
    }
    dirs
}

fn resolve_cli_binary(name: &str, override_path: Option<&str>) -> Option<PathBuf> {
    if let Some(custom) = override_path.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(custom);
        if p.is_file() {
            return Some(p);
        }
    }
    #[cfg(target_os = "windows")]
    let candidates = [
        format!("{name}.cmd"),
        format!("{name}.exe"),
        name.to_string(),
    ];
    #[cfg(not(target_os = "windows"))]
    let candidates = [name.to_string()];

    for dir in cli_search_paths() {
        for cand in &candidates {
            let p = dir.join(cand);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn probe_cli_version(path: &PathBuf) -> Option<String> {
    let out = std::process::Command::new(path)
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        if err.is_empty() {
            Some("installed".to_string())
        } else {
            Some(err.lines().next().unwrap_or("installed").to_string())
        }
    } else {
        Some(text.lines().next().unwrap_or("installed").to_string())
    }
}

#[tauri::command]
async fn check_cli_assistants() -> Result<CliAssistantStatusDto, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let agy_path = resolve_cli_binary("agy", None);
        let agy_version = agy_path.as_ref().and_then(probe_cli_version);
        let codex_path = resolve_cli_binary("codex", None);
        let codex_version = codex_path.as_ref().and_then(probe_cli_version);
        CliAssistantStatusDto {
            agy_installed: agy_path.is_some(),
            agy_path: agy_path.map(|p| p.display().to_string()),
            agy_version,
            codex_installed: codex_path.is_some(),
            codex_path: codex_path.map(|p| p.display().to_string()),
            codex_version,
        }
    })
    .await
    .map_err(|e| format!("CLI check task failed: {e}"))
}

#[tauri::command]
async fn launch_cli_login(payload: CliLoginRequestDto) -> Result<String, String> {
    let provider = payload.provider.trim().to_ascii_lowercase();
    if provider != "antigravity" && provider != "codex" {
        return Err("Unsupported CLI provider. Use 'antigravity' or 'codex'.".to_string());
    }
    let bin_override = payload.binary_override.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let bin_name = if provider == "antigravity" {
            "agy"
        } else {
            "codex"
        };
        let resolved = resolve_cli_binary(bin_name, bin_override.as_deref());
        let shell_cmd = if provider == "antigravity" {
            if let Some(p) = &resolved {
                format!("\"{}\"", p.display())
            } else {
                "agy".to_string()
            }
        } else if let Some(p) = &resolved {
            format!("\"{}\" login", p.display())
        } else {
            "npm install -g @openai/codex && codex login".to_string()
        };

        #[cfg(target_os = "macos")]
        {
            let escaped = shell_cmd.replace('\\', "\\\\").replace('"', "\\\"");
            let script = format!(
                "tell application \"Terminal\"\nactivate\ndo script \"{escaped}\"\nend tell"
            );
            let out = std::process::Command::new("osascript")
                .arg("-e")
                .arg(&script)
                .output()
                .map_err(|e| format!("Failed to open Terminal: {e}"))?;
            if !out.status.success() {
                let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                return Err(format!("Failed to run sign-in command in Terminal: {err}"));
            }
            Ok(shell_cmd)
        }

        #[cfg(target_os = "windows")]
        {
            let out = std::process::Command::new("cmd")
                .args(["/C", "start", "cmd", "/K", &shell_cmd])
                .output()
                .map_err(|e| format!("Failed to open Command Prompt: {e}"))?;
            if !out.status.success() {
                let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                return Err(format!("Failed to open sign-in terminal: {err}"));
            }
            Ok(shell_cmd)
        }

        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            Err(format!("Open a terminal and run: {shell_cmd}"))
        }
    })
    .await
    .map_err(|e| format!("CLI login task failed: {e}"))?
}

#[tauri::command]
async fn run_cli_assistant(
    payload: CliAssistantRequestDto,
) -> Result<CliAssistantResponseDto, String> {
    let provider = payload.provider.trim().to_ascii_lowercase();
    if provider != "antigravity" && provider != "codex" {
        return Err("Unsupported CLI provider. Use 'antigravity' or 'codex'.".to_string());
    }
    let prompt = payload.prompt.trim().to_string();
    if prompt.is_empty() {
        return Err("Prompt must not be empty.".to_string());
    }
    let bin_override = payload.binary_override.clone();
    let model = payload
        .model
        .map(|m| m.trim().to_string())
        .filter(|m| !m.is_empty());

    tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        let bin_name = if provider == "antigravity" {
            "agy"
        } else {
            "codex"
        };
        let bin = resolve_cli_binary(bin_name, bin_override.as_deref()).ok_or_else(|| {
            if provider == "antigravity" {
                "Antigravity CLI (agy) not found. Install Antigravity from https://antigravity.google"
                    .to_string()
            } else {
                "Codex CLI not found. Install it with: npm install -g @openai/codex".to_string()
            }
        })?;

        let mut cmd = std::process::Command::new(&bin);
        // Ensure child process sees Homebrew / npm / local bin paths for Node runtime
        if let Ok(joined) = std::env::join_paths(cli_search_paths()) {
            cmd.env("PATH", joined);
        }
        cmd.stdin(std::process::Stdio::null());

        if provider == "antigravity" {
            cmd.arg("--disable-slash-commands")
                .arg("--output-format")
                .arg("text")
                .arg("--print-timeout")
                .arg("90s");
            if let Some(m) = &model {
                cmd.arg("--model").arg(m);
            }
            cmd.arg("-p").arg(&prompt);
        } else {
            cmd.arg("exec").arg("--skip-git-repo-check");
            if let Some(m) = &model {
                cmd.arg("-m").arg(m);
            }
            cmd.arg(&prompt);
        }

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to start {provider} CLI ({}): {e}", bin.display()))?;

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

        if !output.status.success() {
            let detail = if !stderr.is_empty() {
                stderr
            } else if !stdout.is_empty() {
                stdout
            } else {
                format!("exit code {:?}", output.status.code())
            };
            return Err(format!("{provider} CLI error: {detail}"));
        }

        let reply = if !stdout.is_empty() {
            stdout
        } else if !stderr.is_empty() {
            stderr
        } else {
            "(No output returned from CLI)".to_string()
        };

        Ok(CliAssistantResponseDto {
            reply,
            provider,
            duration_ms: started.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|e| format!("CLI assistant task failed: {e}"))?
}

#[derive(Debug, Deserialize)]
struct StartMobileServerPayload {
    port: Option<u16>,
}

#[tauri::command]
fn get_mobile_server_status(
    state: State<'_, DesktopState>,
) -> mobile_server::MobileServerStatusDto {
    state.mobile_server.status()
}

#[tauri::command]
fn start_mobile_server(
    app: tauri::AppHandle,
    state: State<'_, DesktopState>,
    payload: Option<StartMobileServerPayload>,
) -> Result<mobile_server::MobileServerStatusDto, String> {
    state
        .mobile_server
        .start(payload.and_then(|p| p.port), state.runtime.clone(), app)
}

#[tauri::command]
fn sync_mobile_workspace(state: State<'_, DesktopState>, payload_json: String) {
    state.mobile_server.update_workspace_json(payload_json);
}

#[tauri::command]
fn poll_mobile_drawing_actions(state: State<'_, DesktopState>) -> Vec<serde_json::Value> {
    state.mobile_server.drain_drawing_actions()
}

#[tauri::command]
fn stop_mobile_server(state: State<'_, DesktopState>) -> mobile_server::MobileServerStatusDto {
    state.mobile_server.stop()
}

#[derive(Deserialize)]
struct RemoteNodeProxyRequest {
    base_url: String,
    method: String,
    path: String,
    body: Option<String>,
}

#[derive(Serialize)]
struct RemoteNodeProxyResponse {
    status: u16,
    body: String,
}

fn is_allowed_remote_node_host(host: &str) -> bool {
    let h = host.to_ascii_lowercase();
    if h == "localhost" || h == "127.0.0.1" || h.ends_with(".ts.net") || h.ends_with(".local") {
        return true;
    }
    if let Ok(ip) = h.parse::<std::net::Ipv4Addr>() {
        let oct = ip.octets();
        // RFC1918 private LAN or Tailscale CGNAT (100.64.0.0/10) or loopback
        return oct[0] == 10
            || oct[0] == 127
            || (oct[0] == 192 && oct[1] == 168)
            || (oct[0] == 172 && (16..=31).contains(&oct[1]))
            || (oct[0] == 100 && (64..=127).contains(&oct[1]));
    }
    false
}

#[tauri::command]
async fn proxy_remote_node(
    payload: RemoteNodeProxyRequest,
) -> Result<RemoteNodeProxyResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{Read, Write};
        use std::net::{TcpStream, ToSocketAddrs};
        use std::time::Duration;

        let trimmed = payload.base_url.trim().trim_end_matches('/');
        let without_scheme = trimmed
            .strip_prefix("http://")
            .ok_or_else(|| "Remote node URL must start with http://".to_string())?;
        let authority = without_scheme.split('/').next().unwrap_or("");
        let (host, port) = match authority.rsplit_once(':') {
            Some((h, p)) => {
                let port_num: u16 = p.parse().map_err(|_| "Invalid port".to_string())?;
                (h, port_num)
            }
            None => (authority, 80u16),
        };
        if !is_allowed_remote_node_host(host) {
            return Err(format!(
                "Host '{host}' is not a private LAN, localhost, or Tailscale address"
            ));
        }

        let method = payload.method.trim().to_ascii_uppercase();
        if !matches!(method.as_str(), "GET" | "POST" | "PUT" | "DELETE") {
            return Err("Unsupported HTTP method".to_string());
        }
        let path = if payload.path.starts_with('/') {
            payload.path.clone()
        } else {
            format!("/{}", payload.path)
        };

        let addr = format!("{host}:{port}")
            .to_socket_addrs()
            .map_err(|e| format!("DNS/address error: {e}"))?
            .next()
            .ok_or_else(|| "Could not resolve host".to_string())?;

        let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(5))
            .map_err(|e| format!("Connect failed: {e}"))?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

        let body_bytes = payload.body.as_deref().unwrap_or("").as_bytes();
        let mut req = format!(
            "{method} {path} HTTP/1.1\r\nHost: {host}:{port}\r\nConnection: close\r\nAccept: application/json\r\n"
        );
        if !body_bytes.is_empty() {
            req.push_str(&format!(
                "Content-Type: application/json\r\nContent-Length: {}\r\n",
                body_bytes.len()
            ));
        }
        req.push_str("\r\n");

        stream
            .write_all(req.as_bytes())
            .and_then(|()| stream.write_all(body_bytes))
            .and_then(|()| stream.flush())
            .map_err(|e| format!("Write failed: {e}"))?;

        let mut raw = Vec::new();
        stream
            .read_to_end(&mut raw)
            .map_err(|e| format!("Read failed: {e}"))?;

        let split_pos = raw
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .ok_or_else(|| "Malformed HTTP response".to_string())?;
        let header_str = String::from_utf8_lossy(&raw[..split_pos]);
        let status: u16 = header_str
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|s| s.parse().ok())
            .unwrap_or(502);
        let resp_body = String::from_utf8_lossy(&raw[split_pos + 4..]).into_owned();
        Ok(RemoteNodeProxyResponse {
            status,
            body: resp_body,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

/// Raw binary `application/octet-stream` IPC frame batch (`tauri::ipc::Response`; ADR-0002 / RTSD-02).
/// Packs length-prefixed `[u32_le][ALG2 frame]...` bytes with zero JSON array serialization.
#[tauri::command]
fn poll_binary_frames(state: State<'_, DesktopState>, stream_id: u32) -> tauri::ipc::Response {
    let _ = stream_id;
    let mut rt = state.runtime.lock().expect("runtime lock");
    let frames = rt.poll_live_or_sim_frames(now_ns());
    let packed = AvalonRuntime::pack_frames_raw(&frames);
    tauri::ipc::Response::new(packed)
}

/// Reveal the initially hidden main window once the first launch intro frame has painted.
#[tauri::command]
fn reveal_launch_window(
    window: tauri::WebviewWindow,
    state: State<'_, DesktopState>,
    light: Option<bool>,
) {
    let bg = if light.unwrap_or(false) {
        tauri::window::Color(241, 243, 246, 255)
    } else {
        tauri::window::Color(7, 8, 10, 255)
    };
    let _ = window.set_background_color(Some(bg));
    let show_lights = state.traffic_lights_visible.load(Ordering::SeqCst);
    apply_macos_traffic_lights_visibility(&window, show_lights);
    if !state.window_revealed.swap(true, Ordering::SeqCst) {
        let _ = window.show();
        if state.pending_maximize.swap(false, Ordering::SeqCst) {
            let _ = window.maximize();
        }
        if state.pending_fullscreen.swap(false, Ordering::SeqCst) {
            let _ = window.set_fullscreen(true);
        }
        let _ = window.set_focus();
        // Re-assert traffic light visibility after order-front on macOS.
        let still_show = state.traffic_lights_visible.load(Ordering::SeqCst);
        apply_macos_traffic_lights_visibility(&window, still_show);
    }
}

/// Show or hide the native macOS traffic light buttons (Close / Miniaturize / Zoom).
#[tauri::command]
fn set_traffic_lights_visible(
    window: tauri::WebviewWindow,
    state: State<'_, DesktopState>,
    visible: bool,
) {
    state
        .traffic_lights_visible
        .store(visible, Ordering::SeqCst);
    apply_macos_traffic_lights_visibility(&window, visible);
}

#[tauri::command]
fn window_minimize(window: tauri::WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn window_toggle_maximize(window: tauri::WebviewWindow) -> bool {
    let is_max = window.is_maximized().unwrap_or(false);
    if is_max {
        let _ = window.unmaximize();
        false
    } else {
        let _ = window.maximize();
        true
    }
}

fn save_local_file(directory: &std::path::Path, name: &str, content: &[u8]) -> Result<(), String> {
    std::fs::create_dir_all(directory).map_err(|err| err.to_string())?;
    let mut file = tempfile::NamedTempFile::new_in(directory).map_err(|err| err.to_string())?;
    file.write_all(content).map_err(|err| err.to_string())?;
    file.as_file().sync_all().map_err(|err| err.to_string())?;
    file.persist(directory.join(name))
        .map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
async fn save_mcp_postmortem(report: String, state: State<'_, DesktopState>) -> Result<(), String> {
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !avalon_mcp::stdio_enabled(&data_dir).map_err(|err| err.to_string())? {
            return Err(
                "Enable local MCP in Settings before saving a report for an AI client.".into(),
            );
        }
        save_local_file(
            &data_dir,
            avalon_mcp::ANALYSIS_REPORT_FILE,
            report.as_bytes(),
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn replay_pre_entry_orderflow(
    archive: PathBuf,
    instrument_id: u32,
    entries_sec: Vec<i64>,
    interval_sec: i64,
    tick_size_e9: String,
) -> Result<Vec<avalon_replay::analytics::PreEntryOrderflowResult>, String> {
    if !archive.is_absolute() || archive.extension().and_then(|ext| ext.to_str()) != Some("atvault")
    {
        return Err("Enter the absolute path to an .atvault recording.".into());
    }
    if !archive.metadata().is_ok_and(|metadata| metadata.is_file()) {
        return Err("The .atvault recording could not be opened.".into());
    }
    let tick_size = tick_size_e9
        .parse::<i64>()
        .map_err(|_| "Invalid tick size.")?;
    let to_ns = |seconds: i64| {
        seconds
            .checked_mul(1_000_000_000)
            .ok_or("Invalid timestamp.")
    };
    let entries_ns = entries_sec
        .into_iter()
        .map(to_ns)
        .collect::<Result<Vec<_>, _>>()?;
    let interval_ns = to_ns(interval_sec)?;
    tauri::async_runtime::spawn_blocking(move || {
        avalon_replay::analytics::pre_entry_orderflow_batch_from_atvault(
            &archive,
            avalon_core::InstrumentId(instrument_id),
            &entries_ns,
            interval_ns,
            tick_size,
            5,
        )
    })
    .await
    .map_err(|err| err.to_string())
}

#[tauri::command]
fn local_mcp_settings(
    state: State<'_, DesktopState>,
    enabled: Option<bool>,
) -> Result<serde_json::Value, String> {
    let data_dir = state
        .data_dir
        .canonicalize()
        .map_err(|err| err.to_string())?;
    let data_dir = data_dir
        .to_str()
        .ok_or("Avalon data directory is not valid Unicode.")?;
    if let Some(enabled) = enabled {
        avalon_mcp::set_stdio_enabled(&state.data_dir, enabled).map_err(|err| err.to_string())?;
    }
    let enabled = avalon_mcp::stdio_enabled(&state.data_dir).map_err(|err| err.to_string())?;
    Ok(serde_json::json!({
        "enabled": enabled,
        "dataDir": data_dir
    }))
}

#[tauri::command]
fn window_close(window: tauri::WebviewWindow) {
    let _ = window.close();
}

/// Deterministic frontend paint-readiness sentinel for `UV-05` cold-start telemetry (RTSD-05).
#[tauri::command]
fn report_ui_ready(state: State<'_, DesktopState>, payload: Option<UiReadyPayload>) -> u64 {
    let _ = payload;
    let elapsed_ms = state.boot_instant.elapsed().as_millis() as u64;
    if !state.ready_logged.swap(true, Ordering::SeqCst)
        && std::env::var("AVALON_BENCH_READY").ok().as_deref() == Some("1")
    {
        println!("AVALON_UI_READY_MS={elapsed_ms}");
        let _ = std::io::stdout().flush();
    }
    elapsed_ms
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(mcpt_server::McptServerState::default())
        .manage(updater::UpdaterState::default())
        .manage(research::ResearchState::default())
        .setup(|app| {
            let data_dir = if let Ok(override_dir) = std::env::var("AVALON_DATA_DIR") {
                PathBuf::from(override_dir)
            } else {
                app.path()
                    .app_data_dir()
                    .unwrap_or_else(|_| std::env::temp_dir().join("avalon-data"))
            };
            let desktop_state = DesktopState::new(data_dir).map_err(std::io::Error::other)?;
            // SV-01 / ADR-0009 boot assertions
            {
                let rt = desktop_state.runtime.lock().expect("runtime lock");
                assert!(!rt.config.updates_check_on_startup);
                assert!(!rt.config.live_armed);
                assert!(rt.config.offline_mode);
            }
            app.manage(desktop_state);

            if let Some(main_window) = app.get_webview_window("main") {
                // On Windows, disable the thick native OS title bar so the tab strip
                // merges seamlessly with custom minimize/maximize/close controls (matching macOS Overlay).
                #[cfg(target_os = "windows")]
                {
                    let _ = main_window.set_decorations(false);
                }

                // Restore last closed window size & position while the window is still hidden
                // so the launch intro paints immediately at the saved dimensions.
                let initial_saved = *app
                    .state::<DesktopState>()
                    .last_window_state
                    .lock()
                    .expect("window state lock");
                if let Some(saved) = initial_saved {
                    restore_saved_window_geometry(&main_window, saved);
                }

                apply_macos_traffic_lights_visibility(&main_window, false);

                let win_for_events = main_window.clone();
                let handle_for_events = app.handle().clone();
                main_window.on_window_event(move |event| {
                    let state = handle_for_events.state::<DesktopState>();
                    match event {
                        WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                            state.record_window_state(&win_for_events, false);
                        }
                        WindowEvent::Focused(false) | WindowEvent::CloseRequested { .. } => {
                            state.record_window_state(&win_for_events, true);
                        }
                        WindowEvent::Destroyed => {
                            state.flush_cached_window_state();
                        }
                        _ => {}
                    }
                });

                // Safety fallback: ensure the window never remains hidden if the frontend fails to signal.
                let fallback_handle = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(2500));
                    let state = fallback_handle.state::<DesktopState>();
                    if !state.window_revealed.swap(true, Ordering::SeqCst)
                        && let Some(win) = fallback_handle.get_webview_window("main")
                    {
                        state.traffic_lights_visible.store(true, Ordering::SeqCst);
                        apply_macos_traffic_lights_visibility(&win, true);
                        let _ = win.show();
                        if state.pending_maximize.swap(false, Ordering::SeqCst) {
                            let _ = win.maximize();
                        }
                        if state.pending_fullscreen.swap(false, Ordering::SeqCst) {
                            let _ = win.set_fullscreen(true);
                        }
                        let _ = win.set_focus();
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            local_mcp_settings,
            replay_pre_entry_orderflow,
            save_mcp_postmortem,
            research::research_sweep,
            research::cancel_research_sweep,
            research::list_research_sweeps,
            research::read_research_fills,
            research::research_forward,
            get_boot_config,
            get_workspace_state,
            apply_workspace_patch,
            get_paper_account,
            submit_paper_order,
            kill_switch_cancel_all,
            run_study,
            pine_sidecar::pine_sidecar_status,
            pine_sidecar::configure_pine_sidecar,
            pine_sidecar::pine_sidecar_evaluate,
            pine_sidecar::list_pine_scripts,
            pine_sidecar::save_pine_script,
            get_replay_status,
            control_replay,
            get_settings_cascade,
            update_setting_override,
            reset_setting_override,
            export_workspace_toml,
            set_market_data_source,
            get_market_data_status,
            vest_rest_request,
            load_user_prefs,
            save_user_prefs,
            load_alert_email_config,
            save_alert_email_config,
            send_alert_email,
            load_alert_phone_config,
            save_alert_phone_config,
            send_alert_phone,
            check_cli_assistants,
            launch_cli_login,
            run_cli_assistant,
            get_mobile_server_status,
            start_mobile_server,
            stop_mobile_server,
            sync_mobile_workspace,
            poll_mobile_drawing_actions,
            proxy_remote_node,
            poll_binary_frames,
            reveal_launch_window,
            set_traffic_lights_visible,
            window_minimize,
            window_toggle_maximize,
            window_close,
            report_ui_ready,
            live_desk::live_desk_request,
            mcpt_server::start_mcpt_server,
            mcpt_server::stop_mcpt_server,
            mcpt_server::mcpt_server_logs,
            updater::get_app_update_info,
            updater::check_for_app_update,
            updater::get_app_update_progress,
            updater::install_app_update,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Avalon desktop shell")
        .run(|app_handle, event| match event {
            RunEvent::ExitRequested { .. } | RunEvent::Exit => {
                if matches!(event, RunEvent::Exit)
                    && let Err(error) = app_handle.state::<mcpt_server::McptServerState>().stop()
                {
                    eprintln!("MCPT shutdown failed: {error}");
                }
                let state = app_handle.state::<DesktopState>();
                if let Some(win) = app_handle.get_webview_window("main") {
                    state.record_window_state(&win, true);
                } else {
                    state.flush_cached_window_state();
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tauri_desktop_state_enforces_sv01_and_wal_persistence() {
        let dir = std::env::temp_dir().join(format!("avalon-tauri-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let state = DesktopState::new(dir.clone()).unwrap();
        {
            let mut rt = state.runtime.lock().unwrap();
            assert!(!rt.config.updates_check_on_startup);
            assert!(!rt.config.live_armed);
            assert!(rt.config.offline_mode);
            let status = rt.get_market_data_status();
            assert_eq!(status.source, "paper_sim");
            assert_eq!(status.symbol, "BTC/USD");
            assert!(rt.set_market_data_source("kraken_ws_v2", "ES1!").is_err());
            let frames = rt.poll_live_or_sim_frames(16_000_000);
            let packed = AvalonRuntime::pack_frames_raw(&frames);
            assert!(!packed.is_empty());
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn window_state_round_trips_and_rejects_invalid_sizes() {
        let dir = std::env::temp_dir().join(format!("avalon-winstate-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);

        let saved = SavedWindowState {
            width: 2200,
            height: 1400,
            x: 180,
            y: 96,
            maximized: false,
            fullscreen: false,
        };
        save_window_state(&dir, saved).unwrap();
        assert_eq!(load_window_state(&dir), Some(saved));

        // Tiny bogus sizes should never overwrite a valid saved state.
        let bogus = SavedWindowState {
            width: 0,
            height: 0,
            x: -32000,
            y: -32000,
            maximized: false,
            fullscreen: false,
        };
        save_window_state(&dir, bogus).unwrap();
        assert_eq!(load_window_state(&dir), Some(saved));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_restored_geometry_clamps_disconnected_monitor_to_primary() {
        let primary = MonitorRect {
            x: 0,
            y: 0,
            width: 2880,
            height: 1800,
        };
        // Window still visible on primary keeps exact size & position.
        let on_primary = SavedWindowState {
            width: 2100,
            height: 1300,
            x: 240,
            y: 140,
            maximized: false,
            fullscreen: false,
        };
        assert_eq!(
            resolve_restored_geometry(on_primary, &[primary]),
            RestoredGeometry {
                width: 2100,
                height: 1300,
                x: 240,
                y: 140,
            }
        );

        // Window from a disconnected display centers on primary and clamps oversized dimensions.
        let off_screen = SavedWindowState {
            width: 3400,
            height: 2000,
            x: 4000,
            y: 100,
            maximized: false,
            fullscreen: false,
        };
        assert_eq!(
            resolve_restored_geometry(off_screen, &[primary]),
            RestoredGeometry {
                width: 2880,
                height: 1800,
                x: 0,
                y: 0,
            }
        );
    }
}
