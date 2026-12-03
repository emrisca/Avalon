use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

pub const RELEASES_PAGE_URL: &str = "https://github.com/emrisca/allegedly/releases";
pub const UPDATE_PROGRESS_EVENT: &str = "allegedly://update-progress";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdateInfo {
    pub current_version: String,
    pub platform: String,
    pub arch: String,
    pub releases_url: String,
    pub updater_supported: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResponse {
    /// One of: "available", "up_to_date", "unavailable"
    pub status: String,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub release_notes: Option<String>,
    pub published_at: Option<String>,
    pub releases_url: String,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallProgress {
    /// One of: "idle", "checking", "downloading", "installing", "restarting", "error"
    pub phase: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<u8>,
    pub message: Option<String>,
}

impl Default for UpdateInstallProgress {
    fn default() -> Self {
        Self {
            phase: "idle".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            percent: None,
            message: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallResult {
    pub installed: bool,
    pub version: String,
    pub restarting: bool,
}

pub struct UpdaterState {
    pending: Mutex<Option<Update>>,
    progress: Mutex<UpdateInstallProgress>,
}

impl Default for UpdaterState {
    fn default() -> Self {
        Self {
            pending: Mutex::new(None),
            progress: Mutex::new(UpdateInstallProgress::default()),
        }
    }
}

impl UpdaterState {
    fn set_progress(&self, app: &AppHandle, next: UpdateInstallProgress) {
        if let Ok(mut guard) = self.progress.lock() {
            *guard = next.clone();
        }
        let _ = app.emit(UPDATE_PROGRESS_EVENT, &next);
    }

    fn snapshot_progress(&self) -> UpdateInstallProgress {
        self.progress.lock().map(|g| g.clone()).unwrap_or_default()
    }
}

pub fn compute_progress_percent(downloaded: u64, total: Option<u64>) -> Option<u8> {
    let total = total?;
    if total == 0 {
        return None;
    }
    let scaled = u128::from(downloaded)
        .saturating_mul(100)
        .checked_div(u128::from(total))
        .unwrap_or(0);
    Some(scaled.min(100) as u8)
}

pub fn classify_updater_error(err: &str) -> (bool, String) {
    let lower = err.to_ascii_lowercase();
    if lower.contains("404")
        || lower.contains("not found")
        || lower.contains("failed to get release")
        || lower.contains("could not fetch a valid release json")
    {
        return (
            true,
            "No published release manifest was found on GitHub Releases yet.".to_string(),
        );
    }
    if lower.contains("dns")
        || lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("failed to lookup")
        || lower.contains("connection refused")
        || lower.contains("error sending request")
    {
        return (
            false,
            "Could not reach GitHub Releases. Check your internet connection and try again."
                .to_string(),
        );
    }
    (false, format!("Update check failed: {err}"))
}

#[tauri::command]
pub fn get_app_update_info(app: AppHandle) -> AppUpdateInfo {
    let current_version = app.package_info().version.to_string();
    let updater_supported = cfg!(any(target_os = "macos", target_os = "windows"));
    AppUpdateInfo {
        current_version,
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        releases_url: RELEASES_PAGE_URL.to_string(),
        updater_supported,
    }
}

#[tauri::command]
pub fn get_app_update_progress(state: State<'_, UpdaterState>) -> UpdateInstallProgress {
    state.snapshot_progress()
}

#[tauri::command]
pub async fn check_for_app_update(
    app: AppHandle,
    state: State<'_, UpdaterState>,
) -> Result<UpdateCheckResponse, String> {
    let current_version = app.package_info().version.to_string();
    state.set_progress(
        &app,
        UpdateInstallProgress {
            phase: "checking".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            percent: None,
            message: Some("Checking GitHub Releases for updates…".to_string()),
        },
    );

    let updater = match app.updater() {
        Ok(u) => u,
        Err(err) => {
            let msg = format!("Updater is not configured in this build: {err}");
            state.set_progress(
                &app,
                UpdateInstallProgress {
                    phase: "error".to_string(),
                    downloaded_bytes: 0,
                    total_bytes: None,
                    percent: None,
                    message: Some(msg.clone()),
                },
            );
            return Err(msg);
        }
    };

    match updater.check().await {
        Ok(Some(update)) => {
            let latest_version = update.version.clone();
            let release_notes = update.body.clone();
            let published_at = update.date.map(|d| d.to_string());

            if let Ok(mut guard) = state.pending.lock() {
                *guard = Some(update);
            }
            state.set_progress(&app, UpdateInstallProgress::default());

            Ok(UpdateCheckResponse {
                status: "available".to_string(),
                current_version,
                latest_version: Some(latest_version),
                release_notes,
                published_at,
                releases_url: RELEASES_PAGE_URL.to_string(),
                message: None,
            })
        }
        Ok(None) => {
            if let Ok(mut guard) = state.pending.lock() {
                *guard = None;
            }
            state.set_progress(&app, UpdateInstallProgress::default());

            Ok(UpdateCheckResponse {
                status: "up_to_date".to_string(),
                current_version,
                latest_version: None,
                release_notes: None,
                published_at: None,
                releases_url: RELEASES_PAGE_URL.to_string(),
                message: Some("You are running the latest version of Allegedly.".to_string()),
            })
        }
        Err(err) => {
            let raw = err.to_string();
            let (is_no_release, friendly) = classify_updater_error(&raw);
            if is_no_release {
                if let Ok(mut guard) = state.pending.lock() {
                    *guard = None;
                }
                state.set_progress(&app, UpdateInstallProgress::default());
                Ok(UpdateCheckResponse {
                    status: "up_to_date".to_string(),
                    current_version,
                    latest_version: None,
                    release_notes: None,
                    published_at: None,
                    releases_url: RELEASES_PAGE_URL.to_string(),
                    message: Some(friendly),
                })
            } else {
                state.set_progress(
                    &app,
                    UpdateInstallProgress {
                        phase: "error".to_string(),
                        downloaded_bytes: 0,
                        total_bytes: None,
                        percent: None,
                        message: Some(friendly.clone()),
                    },
                );
                Err(friendly)
            }
        }
    }
}

#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    state: State<'_, UpdaterState>,
) -> Result<UpdateInstallResult, String> {
    let pending_update = {
        let mut guard = state
            .pending
            .lock()
            .map_err(|_| "Updater state lock poisoned".to_string())?;
        guard.take()
    };

    let update = match pending_update {
        Some(u) => u,
        None => {
            let updater = app
                .updater()
                .map_err(|err| format!("Updater is not configured in this build: {err}"))?;
            match updater.check().await {
                Ok(Some(u)) => u,
                Ok(None) => return Err("Allegedly is already up to date.".to_string()),
                Err(err) => {
                    let (_, friendly) = classify_updater_error(&err.to_string());
                    return Err(friendly);
                }
            }
        }
    };

    let version = update.version.clone();
    state.set_progress(
        &app,
        UpdateInstallProgress {
            phase: "downloading".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            percent: Some(0),
            message: Some(format!("Downloading Allegedly v{version}…")),
        },
    );

    let downloaded_acc = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let downloaded_for_cb = std::sync::Arc::clone(&downloaded_acc);
    let app_for_chunk = app.clone();
    let app_for_finish = app.clone();
    let version_for_chunk = version.clone();
    let version_for_finish = version.clone();

    let install_res = update
        .download_and_install(
            move |chunk_len, content_length| {
                let total_downloaded = downloaded_for_cb
                    .fetch_add(chunk_len as u64, std::sync::atomic::Ordering::SeqCst)
                    + (chunk_len as u64);
                let pct = compute_progress_percent(total_downloaded, content_length);
                let next = UpdateInstallProgress {
                    phase: "downloading".to_string(),
                    downloaded_bytes: total_downloaded,
                    total_bytes: content_length,
                    percent: pct,
                    message: Some(format!("Downloading Allegedly v{version_for_chunk}…")),
                };
                let st = app_for_chunk.state::<UpdaterState>();
                st.set_progress(&app_for_chunk, next);
            },
            move || {
                let st = app_for_finish.state::<UpdaterState>();
                let prev = st.snapshot_progress();
                st.set_progress(
                    &app_for_finish,
                    UpdateInstallProgress {
                        phase: "installing".to_string(),
                        downloaded_bytes: prev.downloaded_bytes,
                        total_bytes: prev.total_bytes,
                        percent: Some(100),
                        message: Some(format!("Installing Allegedly v{version_for_finish}…")),
                    },
                );
            },
        )
        .await;

    if let Err(err) = install_res {
        let msg = format!("Failed to install update v{version}: {err}");
        state.set_progress(
            &app,
            UpdateInstallProgress {
                phase: "error".to_string(),
                downloaded_bytes: downloaded_acc.load(std::sync::atomic::Ordering::SeqCst),
                total_bytes: None,
                percent: None,
                message: Some(msg.clone()),
            },
        );
        return Err(msg);
    }

    state.set_progress(
        &app,
        UpdateInstallProgress {
            phase: "restarting".to_string(),
            downloaded_bytes: downloaded_acc.load(std::sync::atomic::Ordering::SeqCst),
            total_bytes: None,
            percent: Some(100),
            message: Some(format!("Restarting into Allegedly v{version}…")),
        },
    );

    // Schedule restart slightly after IPC response flushes so the UI displays "Restarting…"
    let restart_handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(350));
        restart_handle.restart();
    });

    Ok(UpdateInstallResult {
        installed: true,
        version,
        restarting: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_integer_download_percentages_cleanly() {
        assert_eq!(compute_progress_percent(0, None), None);
        assert_eq!(compute_progress_percent(100, Some(0)), None);
        assert_eq!(compute_progress_percent(0, Some(1000)), Some(0));
        assert_eq!(compute_progress_percent(250, Some(1000)), Some(25));
        assert_eq!(compute_progress_percent(1000, Some(1000)), Some(100));
        assert_eq!(compute_progress_percent(1500, Some(1000)), Some(100));
    }

    #[test]
    fn classifies_missing_release_and_network_errors() {
        let (no_rel, msg) =
            classify_updater_error("Could not fetch a valid release JSON from the remote");
        assert!(no_rel);
        assert!(msg.contains("No published release"));

        let (no_rel_404, _) = classify_updater_error("HTTP status client error (404 Not Found)");
        assert!(no_rel_404);

        let (no_rel_net, net_msg) =
            classify_updater_error("error sending request for url: dns error");
        assert!(!no_rel_net);
        assert!(net_msg.contains("internet connection"));
    }
}
