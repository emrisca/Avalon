//! Phone push notification delivery module (ntfy, Pushover, Telegram Bot, Custom Webhook).
//! Credentials are stored only in local user app config — never hardcoded or committed.

use crate::vest_rest::{http_json_request, http_json_request_blocking};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const DEFAULT_NTFY_SERVER_URL: &str = "https://ntfy.sh";
pub const PUSHOVER_MESSAGES_URL: &str = "https://api.pushover.net/1/messages.json";
pub const TELEGRAM_API_BASE_URL: &str = "https://api.telegram.org";
const PHONE_CONFIG_FILE: &str = "alert_phone_config.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PhoneProviderKind {
    Ntfy,
    Pushover,
    Telegram,
    Webhook,
}

impl Default for PhoneProviderKind {
    fn default() -> Self {
        Self::Ntfy
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlertPhoneConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub provider: PhoneProviderKind,
    #[serde(default = "default_ntfy_server_url")]
    pub ntfy_server_url: String,
    #[serde(default)]
    pub ntfy_topic: String,
    #[serde(default)]
    pub ntfy_token: String,
    #[serde(default)]
    pub pushover_app_token: String,
    #[serde(default)]
    pub pushover_user_key: String,
    #[serde(default)]
    pub pushover_priority: i8,
    #[serde(default)]
    pub pushover_sound: String,
    #[serde(default)]
    pub telegram_bot_token: String,
    #[serde(default)]
    pub telegram_chat_id: String,
    #[serde(default)]
    pub webhook_url: String,
    #[serde(default)]
    pub webhook_header_name: String,
    #[serde(default)]
    pub webhook_header_value: String,
}

fn default_ntfy_server_url() -> String {
    DEFAULT_NTFY_SERVER_URL.to_string()
}

impl Default for AlertPhoneConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: PhoneProviderKind::Ntfy,
            ntfy_server_url: default_ntfy_server_url(),
            ntfy_topic: String::new(),
            ntfy_token: String::new(),
            pushover_app_token: String::new(),
            pushover_user_key: String::new(),
            pushover_priority: 0,
            pushover_sound: String::new(),
            telegram_bot_token: String::new(),
            telegram_chat_id: String::new(),
            webhook_url: String::new(),
            webhook_header_name: String::new(),
            webhook_header_value: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlertPhonePayload {
    pub symbol: String,
    pub condition: String,
    pub target_price: String,
    pub trigger_price: String,
    pub timestamp_iso: String,
    #[serde(default)]
    pub custom_message: String,
    #[serde(default)]
    pub is_test: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlertPhoneSendResult {
    pub ok: bool,
    pub provider: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedPhoneRequest {
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub json_body: String,
    pub provider_label: &'static str,
    pub success_summary: String,
}

pub fn phone_config_path(data_dir: &Path) -> PathBuf {
    data_dir.join(PHONE_CONFIG_FILE)
}

pub fn load_alert_phone_config(data_dir: &Path) -> AlertPhoneConfig {
    let Ok(raw) = std::fs::read_to_string(phone_config_path(data_dir)) else {
        return AlertPhoneConfig::default();
    };
    serde_json::from_str::<AlertPhoneConfig>(&raw).unwrap_or_default()
}

pub fn save_alert_phone_config(data_dir: &Path, cfg: &AlertPhoneConfig) -> Result<(), String> {
    std::fs::create_dir_all(data_dir)
        .map_err(|e| format!("failed to create config dir: {e}"))?;
    let path = phone_config_path(data_dir);
    let tmp = data_dir.join(format!("{PHONE_CONFIG_FILE}.tmp"));
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("failed to serialize phone alert config: {e}"))?;
    std::fs::write(&tmp, json)
        .map_err(|e| format!("failed to write phone alert config: {e}"))?;
    std::fs::rename(&tmp, &path)
        .map_err(|e| format!("failed to commit phone alert config: {e}"))?;
    Ok(())
}

/// Format phone push title & body clearly with symbol, condition, target/trigger price, timestamp, and custom message.
pub fn format_alert_phone(payload: &AlertPhonePayload) -> (String, String) {
    let title = if payload.is_test {
        format!("{} Alert Triggered (Test)", payload.symbol)
    } else {
        format!("{} Alert Triggered", payload.symbol)
    };
    let mut lines = vec![
        format!("Condition: {}", payload.condition),
        format!("Target: {}", payload.target_price),
        format!("Trigger: {}", payload.trigger_price),
        format!("Time: {}", payload.timestamp_iso),
    ];
    let custom = payload.custom_message.trim();
    if !custom.is_empty() {
        lines.push(format!("Message: {custom}"));
    }
    (title, lines.join("\n"))
}

fn resolve_ntfy_server_and_topic(cfg: &AlertPhoneConfig) -> Result<(String, String), String> {
    let raw_topic = cfg.ntfy_topic.trim();
    if raw_topic.is_empty() {
        return Err("ntfy topic is required (e.g. my-allegedly-alerts)".to_string());
    }
    if raw_topic.starts_with("http://") || raw_topic.starts_with("https://") {
        let trimmed = raw_topic.trim_end_matches('/');
        let Some((base, topic)) = trimmed.rsplit_once('/') else {
            return Err("Invalid ntfy topic URL".to_string());
        };
        if topic.is_empty() || base == "http:/" || base == "https:/" {
            return Err("Invalid ntfy topic URL (missing topic segment)".to_string());
        }
        return Ok((base.to_string(), topic.to_string()));
    }

    let server = if cfg.ntfy_server_url.trim().is_empty() {
        DEFAULT_NTFY_SERVER_URL
    } else {
        cfg.ntfy_server_url.trim().trim_end_matches('/')
    };
    let topic = raw_topic.trim_matches('/');
    if topic.is_empty() {
        return Err("ntfy topic is required".to_string());
    }
    Ok((server.to_string(), topic.to_string()))
}

/// Build the HTTP POST request (URL, headers, JSON body) for the selected phone push provider.
/// `endpoint_override` is intended for local loopback mock servers in tests.
pub fn build_phone_request(
    cfg: &AlertPhoneConfig,
    payload: &AlertPhonePayload,
    endpoint_override: Option<&str>,
) -> Result<PreparedPhoneRequest, String> {
    let (title, body) = format_alert_phone(payload);

    match cfg.provider {
        PhoneProviderKind::Ntfy => {
            let (server, topic) = resolve_ntfy_server_and_topic(cfg)?;
            let url = endpoint_override
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("{server}/"));
            let mut headers = Vec::new();
            if !cfg.ntfy_token.trim().is_empty() {
                headers.push((
                    "Authorization".to_string(),
                    format!("Bearer {}", cfg.ntfy_token.trim()),
                ));
            }
            let json_body = serde_json::json!({
                "topic": topic,
                "title": title,
                "message": body,
                "priority": 4,
                "tags": ["bell"],
            })
            .to_string();
            Ok(PreparedPhoneRequest {
                url,
                headers,
                json_body,
                provider_label: "ntfy",
                success_summary: format!("Phone alert pushed via ntfy (topic: {topic})"),
            })
        }
        PhoneProviderKind::Pushover => {
            if cfg.pushover_app_token.trim().is_empty() {
                return Err("Pushover App Token is required".to_string());
            }
            if cfg.pushover_user_key.trim().is_empty() {
                return Err("Pushover User Key is required".to_string());
            }
            let url = endpoint_override
                .unwrap_or(PUSHOVER_MESSAGES_URL)
                .to_string();
            let priority = cfg.pushover_priority.clamp(-2, 1);
            let mut body_obj = serde_json::json!({
                "token": cfg.pushover_app_token.trim(),
                "user": cfg.pushover_user_key.trim(),
                "title": title,
                "message": body,
                "priority": priority,
            });
            if !cfg.pushover_sound.trim().is_empty()
                && let Some(map) = body_obj.as_object_mut()
            {
                map.insert(
                    "sound".to_string(),
                    serde_json::Value::String(cfg.pushover_sound.trim().to_string()),
                );
            }
            Ok(PreparedPhoneRequest {
                url,
                headers: Vec::new(),
                json_body: body_obj.to_string(),
                provider_label: "pushover",
                success_summary: "Phone alert pushed via Pushover".to_string(),
            })
        }
        PhoneProviderKind::Telegram => {
            let bot_token = cfg.telegram_bot_token.trim();
            let chat_id = cfg.telegram_chat_id.trim();
            if bot_token.is_empty() {
                return Err("Telegram Bot Token is required".to_string());
            }
            if chat_id.is_empty() {
                return Err("Telegram Chat ID is required".to_string());
            }
            let url = endpoint_override
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("{TELEGRAM_API_BASE_URL}/bot{bot_token}/sendMessage"));
            let json_body = serde_json::json!({
                "chat_id": chat_id,
                "text": format!("{title}\n\n{body}"),
            })
            .to_string();
            Ok(PreparedPhoneRequest {
                url,
                headers: Vec::new(),
                json_body,
                provider_label: "telegram",
                success_summary: format!("Phone alert sent via Telegram (chat: {chat_id})"),
            })
        }
        PhoneProviderKind::Webhook => {
            let url = endpoint_override
                .unwrap_or(cfg.webhook_url.trim())
                .to_string();
            if url.is_empty() {
                return Err("Webhook URL is required for Custom Webhook phone alerts".to_string());
            }
            let mut headers = Vec::new();
            let header_val = cfg.webhook_header_value.trim();
            if !header_val.is_empty() {
                let header_name = if cfg.webhook_header_name.trim().is_empty() {
                    "Authorization"
                } else {
                    cfg.webhook_header_name.trim()
                };
                headers.push((header_name.to_string(), header_val.to_string()));
            }
            let json_body = serde_json::json!({
                "title": title,
                "body": body,
                "content": format!("**{title}**\n{body}"),
                "text": format!("{title}\n{body}"),
                "value1": payload.symbol,
                "value2": format!("{} {} (trigger {})", payload.condition, payload.target_price, payload.trigger_price),
                "value3": payload.custom_message,
                "alert": payload,
            })
            .to_string();
            Ok(PreparedPhoneRequest {
                url,
                headers,
                json_body,
                provider_label: "webhook",
                success_summary: "Phone alert dispatched via custom webhook".to_string(),
            })
        }
    }
}

/// Dispatch a phone push alert asynchronously (non-blocking for Tauri async commands).
pub async fn dispatch_alert_phone_async(
    cfg: &AlertPhoneConfig,
    payload: &AlertPhonePayload,
    endpoint_override: Option<&str>,
) -> Result<AlertPhoneSendResult, String> {
    let req = build_phone_request(cfg, payload, endpoint_override)?;
    let header_refs: Vec<(&str, &str)> = req
        .headers
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    let resp = http_json_request(
        "POST",
        &req.url,
        &header_refs,
        Some(&req.json_body),
        Duration::from_secs(10),
    )
    .await?;
    if resp.status < 200 || resp.status >= 300 {
        return Err(format!(
            "{} phone push HTTP {}: {}",
            req.provider_label,
            resp.status,
            resp.body.chars().take(240).collect::<String>()
        ));
    }
    Ok(AlertPhoneSendResult {
        ok: true,
        provider: req.provider_label.to_string(),
        message: req.success_summary,
    })
}

/// Blocking wrapper for synchronous callers and unit tests.
pub fn dispatch_alert_phone(
    cfg: &AlertPhoneConfig,
    payload: &AlertPhonePayload,
    endpoint_override: Option<&str>,
) -> Result<AlertPhoneSendResult, String> {
    let req = build_phone_request(cfg, payload, endpoint_override)?;
    let header_refs: Vec<(&str, &str)> = req
        .headers
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    let resp = http_json_request_blocking(
        "POST",
        &req.url,
        &header_refs,
        Some(&req.json_body),
        Duration::from_secs(10),
    )?;
    if resp.status < 200 || resp.status >= 300 {
        return Err(format!(
            "{} phone push HTTP {}: {}",
            req.provider_label,
            resp.status,
            resp.body.chars().take(240).collect::<String>()
        ));
    }
    Ok(AlertPhoneSendResult {
        ok: true,
        provider: req.provider_label.to_string(),
        message: req.success_summary,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_payload() -> AlertPhonePayload {
        AlertPhonePayload {
            symbol: "BTC/USD".to_string(),
            condition: "Crossing Up".to_string(),
            target_price: "96,000.00".to_string(),
            trigger_price: "96,042.50".to_string(),
            timestamp_iso: "2026-12-02T19:30:00.000Z".to_string(),
            custom_message: "Breakout above 96k!".to_string(),
            is_test: false,
        }
    }

    #[test]
    fn formats_phone_alert_title_and_body() {
        let payload = sample_payload();
        let (title, body) = format_alert_phone(&payload);
        assert_eq!(title, "BTC/USD Alert Triggered");
        assert!(body.contains("Condition: Crossing Up"));
        assert!(body.contains("Target: 96,000.00"));
        assert!(body.contains("Trigger: 96,042.50"));
        assert!(body.contains("Time: 2026-12-02T19:30:00.000Z"));
        assert!(body.contains("Message: Breakout above 96k!"));

        let test_payload = AlertPhonePayload {
            is_test: true,
            custom_message: String::new(),
            ..payload
        };
        let (test_title, test_body) = format_alert_phone(&test_payload);
        assert_eq!(test_title, "BTC/USD Alert Triggered (Test)");
        assert!(!test_body.contains("Message:"));
    }

    #[test]
    fn builds_requests_for_all_four_providers() {
        let payload = sample_payload();

        // 1. ntfy (including full URL pasted in topic)
        let ntfy_cfg = AlertPhoneConfig {
            enabled: true,
            provider: PhoneProviderKind::Ntfy,
            ntfy_topic: "https://ntfy.example.org/my-alerts".to_string(),
            ntfy_token: "tk_secret_123".to_string(),
            ..Default::default()
        };
        let ntfy_req = build_phone_request(&ntfy_cfg, &payload, None).unwrap();
        assert_eq!(ntfy_req.url, "https://ntfy.example.org/");
        assert_eq!(
            ntfy_req.headers,
            vec![("Authorization".to_string(), "Bearer tk_secret_123".to_string())]
        );
        let ntfy_json: serde_json::Value = serde_json::from_str(&ntfy_req.json_body).unwrap();
        assert_eq!(ntfy_json["topic"], "my-alerts");
        assert_eq!(ntfy_json["title"], "BTC/USD Alert Triggered");

        // 2. Pushover
        let po_cfg = AlertPhoneConfig {
            enabled: true,
            provider: PhoneProviderKind::Pushover,
            pushover_app_token: "app_tok".to_string(),
            pushover_user_key: "usr_key".to_string(),
            pushover_priority: 1,
            pushover_sound: "siren".to_string(),
            ..Default::default()
        };
        let po_req = build_phone_request(&po_cfg, &payload, None).unwrap();
        assert_eq!(po_req.url, PUSHOVER_MESSAGES_URL);
        let po_json: serde_json::Value = serde_json::from_str(&po_req.json_body).unwrap();
        assert_eq!(po_json["token"], "app_tok");
        assert_eq!(po_json["user"], "usr_key");
        assert_eq!(po_json["priority"], 1);
        assert_eq!(po_json["sound"], "siren");

        // 3. Telegram
        let tg_cfg = AlertPhoneConfig {
            enabled: true,
            provider: PhoneProviderKind::Telegram,
            telegram_bot_token: "123456:ABC-DEF".to_string(),
            telegram_chat_id: "987654321".to_string(),
            ..Default::default()
        };
        let tg_req = build_phone_request(&tg_cfg, &payload, None).unwrap();
        assert_eq!(
            tg_req.url,
            "https://api.telegram.org/bot123456:ABC-DEF/sendMessage"
        );
        let tg_json: serde_json::Value = serde_json::from_str(&tg_req.json_body).unwrap();
        assert_eq!(tg_json["chat_id"], "987654321");
        assert!(tg_json["text"].as_str().unwrap().contains("BTC/USD Alert Triggered"));

        // 4. Custom Webhook
        let wh_cfg = AlertPhoneConfig {
            enabled: true,
            provider: PhoneProviderKind::Webhook,
            webhook_url: "https://hooks.example.com/push".to_string(),
            webhook_header_name: "X-Api-Key".to_string(),
            webhook_header_value: "secret-key".to_string(),
            ..Default::default()
        };
        let wh_req = build_phone_request(&wh_cfg, &payload, None).unwrap();
        assert_eq!(wh_req.url, "https://hooks.example.com/push");
        assert_eq!(
            wh_req.headers,
            vec![("X-Api-Key".to_string(), "secret-key".to_string())]
        );
        let wh_json: serde_json::Value = serde_json::from_str(&wh_req.json_body).unwrap();
        assert_eq!(wh_json["title"], "BTC/USD Alert Triggered");
        assert_eq!(wh_json["value1"], "BTC/USD");
        assert_eq!(wh_json["alert"]["symbol"], "BTC/USD");
    }

    #[test]
    fn persists_and_reloads_phone_config() {
        let dir = std::env::temp_dir().join(format!(
            "allegedly-phone-cfg-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);

        let cfg = AlertPhoneConfig {
            enabled: true,
            provider: PhoneProviderKind::Ntfy,
            ntfy_server_url: "https://ntfy.sh".to_string(),
            ntfy_topic: "allegedly-test-topic".to_string(),
            ntfy_token: "tk_123".to_string(),
            ..Default::default()
        };
        save_alert_phone_config(&dir, &cfg).unwrap();
        let loaded = load_alert_phone_config(&dir);
        assert_eq!(loaded, cfg);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dispatches_ntfy_and_telegram_against_local_mock_server() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();

        let server = std::thread::spawn(move || {
            for expected_marker in ["my-phone-topic", "99887766"] {
                let (mut sock, _) = listener.accept().unwrap();
                let _ = sock.set_read_timeout(Some(Duration::from_secs(2)));
                let mut req_bytes = Vec::new();
                let mut buf = [0u8; 4096];
                while let Ok(n) = sock.read(&mut buf) {
                    if n == 0 {
                        break;
                    }
                    req_bytes.extend_from_slice(&buf[..n]);
                    if String::from_utf8_lossy(&req_bytes).contains(expected_marker) {
                        break;
                    }
                }
                let req = String::from_utf8_lossy(&req_bytes).into_owned();
                assert!(req.contains("POST /"));
                assert!(req.contains(expected_marker));
                assert!(req.contains("BTC/USD Alert Triggered"));
                let resp = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}";
                sock.write_all(resp.as_bytes()).unwrap();
                let _ = sock.flush();
            }
        });

        let payload = sample_payload();
        let ntfy_cfg = AlertPhoneConfig {
            enabled: true,
            provider: PhoneProviderKind::Ntfy,
            ntfy_topic: "my-phone-topic".to_string(),
            ntfy_token: "tk_live".to_string(),
            ..Default::default()
        };
        let ntfy_res = dispatch_alert_phone(
            &ntfy_cfg,
            &payload,
            Some(&format!("http://{addr}/")),
        )
        .expect("mock ntfy dispatch should succeed");
        assert!(ntfy_res.ok);
        assert_eq!(ntfy_res.provider, "ntfy");

        let tg_cfg = AlertPhoneConfig {
            enabled: true,
            provider: PhoneProviderKind::Telegram,
            telegram_bot_token: "111:AAA".to_string(),
            telegram_chat_id: "99887766".to_string(),
            ..Default::default()
        };
        let tg_res = dispatch_alert_phone(
            &tg_cfg,
            &payload,
            Some(&format!("http://{addr}/sendMessage")),
        )
        .expect("mock telegram dispatch should succeed");
        assert!(tg_res.ok);
        assert_eq!(tg_res.provider, "telegram");

        server.join().unwrap();
    }
}
