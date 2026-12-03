//! Email-on-alert-cross delivery module (Resend API, Webhook relay, and SMTP).
//! Credentials are stored only in local user app config — never hardcoded or committed.

use crate::vest_rest::http_json_request_blocking;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const RESEND_EMAILS_URL: &str = "https://api.resend.com/emails";
const EMAIL_CONFIG_FILE: &str = "alert_email_config.json";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EmailProviderKind {
    #[default]
    Resend,
    Webhook,
    Smtp,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlertEmailConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub provider: EmailProviderKind,
    #[serde(default)]
    pub to_email: String,
    #[serde(default)]
    pub from_email: String,
    #[serde(default)]
    pub api_key: String,
    #[serde(default)]
    pub webhook_url: String,
    #[serde(default)]
    pub smtp_host: String,
    #[serde(default = "default_smtp_port")]
    pub smtp_port: u16,
    #[serde(default)]
    pub smtp_username: String,
    #[serde(default)]
    pub smtp_password: String,
    #[serde(default = "default_true")]
    pub smtp_use_tls: bool,
}

fn default_smtp_port() -> u16 {
    587
}

fn default_true() -> bool {
    true
}

impl Default for AlertEmailConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: EmailProviderKind::Resend,
            to_email: String::new(),
            from_email: "Allegedly Alerts <onboarding@resend.dev>".to_string(),
            api_key: String::new(),
            webhook_url: String::new(),
            smtp_host: String::new(),
            smtp_port: 587,
            smtp_username: String::new(),
            smtp_password: String::new(),
            smtp_use_tls: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AlertEmailPayload {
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
pub struct AlertEmailSendResult {
    pub ok: bool,
    pub provider: String,
    pub message: String,
}

pub fn email_config_path(data_dir: &Path) -> PathBuf {
    data_dir.join(EMAIL_CONFIG_FILE)
}

pub fn load_alert_email_config(data_dir: &Path) -> AlertEmailConfig {
    let Ok(raw) = std::fs::read_to_string(email_config_path(data_dir)) else {
        return AlertEmailConfig::default();
    };
    serde_json::from_str::<AlertEmailConfig>(&raw).unwrap_or_default()
}

pub fn save_alert_email_config(data_dir: &Path, cfg: &AlertEmailConfig) -> Result<(), String> {
    std::fs::create_dir_all(data_dir).map_err(|e| format!("failed to create config dir: {e}"))?;
    let path = email_config_path(data_dir);
    let tmp = data_dir.join(format!("{EMAIL_CONFIG_FILE}.tmp"));
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("failed to serialize email config: {e}"))?;
    std::fs::write(&tmp, json).map_err(|e| format!("failed to write email config: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("failed to commit email config: {e}"))?;
    Ok(())
}

pub fn format_alert_email(payload: &AlertEmailPayload) -> (String, String) {
    let prefix = if payload.is_test {
        "[Allegedly Test Alert]"
    } else {
        "[Allegedly Alert]"
    };
    let subject = format!(
        "{prefix} {} {} {}",
        payload.symbol, payload.condition, payload.target_price
    );
    let custom_line = if payload.custom_message.trim().is_empty() {
        "(none)".to_string()
    } else {
        payload.custom_message.trim().to_string()
    };
    let body = format!(
        "Allegedly Price Alert Triggered\n\
         ================================\n\
         Symbol:        {}\n\
         Condition:     {}\n\
         Target Price:  {}\n\
         Trigger Price: {}\n\
         Timestamp:     {}\n\
         Message:       {}\n",
        payload.symbol,
        payload.condition,
        payload.target_price,
        payload.trigger_price,
        payload.timestamp_iso,
        custom_line
    );
    (subject, body)
}

fn validate_email(addr: &str) -> bool {
    let trimmed = addr.trim();
    let Some((local, domain)) = trimmed.split_once('@') else {
        return false;
    };
    !local.is_empty() && domain.contains('.') && !domain.starts_with('.') && !domain.ends_with('.')
}

/// Dispatch an alert email via Resend API, Webhook relay, or SMTP.
/// `endpoint_override` is intended for local loopback mock servers in tests.
pub fn dispatch_alert_email(
    cfg: &AlertEmailConfig,
    payload: &AlertEmailPayload,
    endpoint_override: Option<&str>,
) -> Result<AlertEmailSendResult, String> {
    if !validate_email(&cfg.to_email) {
        return Err("Invalid destination email address (expected name@domain.tld)".to_string());
    }
    let (subject, body) = format_alert_email(payload);

    match cfg.provider {
        EmailProviderKind::Resend => {
            if cfg.api_key.trim().is_empty() {
                return Err("Resend API key is required".to_string());
            }
            let from = if cfg.from_email.trim().is_empty() {
                "Allegedly Alerts <onboarding@resend.dev>"
            } else {
                cfg.from_email.trim()
            };
            let url = endpoint_override.unwrap_or(RESEND_EMAILS_URL);
            let auth = format!("Bearer {}", cfg.api_key.trim());
            let json_body = serde_json::json!({
                "from": from,
                "to": [cfg.to_email.trim()],
                "subject": subject,
                "text": body,
            })
            .to_string();

            let resp = http_json_request_blocking(
                "POST",
                url,
                &[("Authorization", &auth)],
                Some(&json_body),
                Duration::from_secs(10),
            )?;
            if resp.status < 200 || resp.status >= 300 {
                return Err(format!(
                    "Resend API HTTP {}: {}",
                    resp.status,
                    resp.body.chars().take(240).collect::<String>()
                ));
            }
            Ok(AlertEmailSendResult {
                ok: true,
                provider: "resend".to_string(),
                message: format!("Email sent to {} via Resend", cfg.to_email.trim()),
            })
        }
        EmailProviderKind::Webhook => {
            let url = endpoint_override.unwrap_or(cfg.webhook_url.trim());
            if url.is_empty() {
                return Err("Webhook URL is required for Webhook email delivery".to_string());
            }
            let json_body = serde_json::json!({
                "to": cfg.to_email.trim(),
                "from": cfg.from_email.trim(),
                "subject": subject,
                "body": body,
                "alert": payload,
            })
            .to_string();
            let auth_header = if cfg.api_key.trim().is_empty() {
                None
            } else {
                Some(format!("Bearer {}", cfg.api_key.trim()))
            };
            let mut headers: Vec<(&str, &str)> = Vec::new();
            if let Some(ref auth) = auth_header {
                headers.push(("Authorization", auth.as_str()));
            }
            let resp = http_json_request_blocking(
                "POST",
                url,
                &headers,
                Some(&json_body),
                Duration::from_secs(10),
            )?;
            if resp.status < 200 || resp.status >= 300 {
                return Err(format!(
                    "Email webhook HTTP {}: {}",
                    resp.status,
                    resp.body.chars().take(240).collect::<String>()
                ));
            }
            Ok(AlertEmailSendResult {
                ok: true,
                provider: "webhook".to_string(),
                message: format!(
                    "Alert email dispatched to {} via webhook",
                    cfg.to_email.trim()
                ),
            })
        }
        EmailProviderKind::Smtp => {
            if cfg.smtp_host.trim().is_empty() {
                return Err("SMTP host is required".to_string());
            }
            let from = if cfg.from_email.trim().is_empty() {
                cfg.smtp_username.trim()
            } else {
                cfg.from_email.trim()
            };
            if from.is_empty() {
                return Err("Sender email (From) or SMTP username is required".to_string());
            }
            send_smtp_blocking(cfg, from, &subject, &body)?;
            Ok(AlertEmailSendResult {
                ok: true,
                provider: "smtp".to_string(),
                message: format!(
                    "Email sent to {} via SMTP ({}:{})",
                    cfg.to_email.trim(),
                    cfg.smtp_host.trim(),
                    cfg.smtp_port
                ),
            })
        }
    }
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn send_smtp_blocking(
    cfg: &AlertEmailConfig,
    from: &str,
    subject: &str,
    body: &str,
) -> Result<(), String> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("failed to build tokio runtime: {e}"))?;
    rt.block_on(send_smtp_async(cfg, from, subject, body))
}

async fn read_smtp_reply<R: tokio::io::AsyncBufRead + Unpin>(
    reader: &mut R,
) -> Result<(u16, String), String> {
    use tokio::io::AsyncBufReadExt;
    let mut full = String::new();
    let mut code = 0u16;
    loop {
        let mut line = String::new();
        let n = tokio::time::timeout(Duration::from_secs(10), reader.read_line(&mut line))
            .await
            .map_err(|_| "SMTP read timeout".to_string())?
            .map_err(|e| format!("SMTP read error: {e}"))?;
        if n == 0 {
            return Err("SMTP connection closed unexpectedly".to_string());
        }
        if line.len() >= 3
            && let Ok(parsed) = line[..3].parse::<u16>()
        {
            code = parsed;
        }
        full.push_str(&line);
        if line.len() < 4 || line.as_bytes()[3] != b'-' {
            break;
        }
    }
    Ok((code, full))
}

async fn smtp_cmd<S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin>(
    stream: &mut tokio::io::BufStream<S>,
    cmd: &str,
    expected_prefix: u16,
) -> Result<String, String> {
    use tokio::io::AsyncWriteExt;
    stream
        .write_all(cmd.as_bytes())
        .await
        .map_err(|e| format!("SMTP write error: {e}"))?;
    stream
        .write_all(b"\r\n")
        .await
        .map_err(|e| format!("SMTP write error: {e}"))?;
    stream
        .flush()
        .await
        .map_err(|e| format!("SMTP flush error: {e}"))?;
    let (code, reply) = read_smtp_reply(stream).await?;
    if code / 100 != expected_prefix {
        return Err(format!("SMTP error ({code}): {}", reply.trim()));
    }
    Ok(reply)
}

async fn smtp_session_over<S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin>(
    mut stream: tokio::io::BufStream<S>,
    cfg: &AlertEmailConfig,
    from: &str,
    subject: &str,
    body: &str,
    already_greeted: bool,
) -> Result<(), String> {
    if !already_greeted {
        let (code, reply) = read_smtp_reply(&mut stream).await?;
        if code / 100 != 2 {
            return Err(format!("SMTP banner error ({code}): {}", reply.trim()));
        }
    }
    smtp_cmd(&mut stream, "EHLO allegedly.local", 2).await?;
    if !cfg.smtp_username.trim().is_empty() {
        smtp_cmd(&mut stream, "AUTH LOGIN", 3).await?;
        smtp_cmd(
            &mut stream,
            &base64_encode(cfg.smtp_username.trim().as_bytes()),
            3,
        )
        .await?;
        smtp_cmd(&mut stream, &base64_encode(cfg.smtp_password.as_bytes()), 2).await?;
    }
    let clean_from = from
        .split('<')
        .next_back()
        .unwrap_or(from)
        .trim_end_matches('>')
        .trim();
    smtp_cmd(&mut stream, &format!("MAIL FROM:<{clean_from}>"), 2).await?;
    smtp_cmd(
        &mut stream,
        &format!("RCPT TO:<{}>", cfg.to_email.trim()),
        2,
    )
    .await?;
    smtp_cmd(&mut stream, "DATA", 3).await?;
    let msg = format!(
        "From: {from}\r\nTo: {}\r\nSubject: {subject}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{}\r\n.",
        cfg.to_email.trim(),
        body.replace("\r\n", "\n").replace('\n', "\r\n")
    );
    smtp_cmd(&mut stream, &msg, 2).await?;
    let _ = smtp_cmd(&mut stream, "QUIT", 2).await;
    Ok(())
}

async fn send_smtp_async(
    cfg: &AlertEmailConfig,
    from: &str,
    subject: &str,
    body: &str,
) -> Result<(), String> {
    let addr = format!("{}:{}", cfg.smtp_host.trim(), cfg.smtp_port);
    let tcp = tokio::time::timeout(
        Duration::from_secs(10),
        tokio::net::TcpStream::connect(&addr),
    )
    .await
    .map_err(|_| format!("SMTP connect timeout to {addr}"))?
    .map_err(|e| format!("SMTP connect error to {addr}: {e}"))?;

    if !cfg.smtp_use_tls {
        let stream = tokio::io::BufStream::new(tcp);
        return smtp_session_over(stream, cfg, from, subject, body, false).await;
    }

    let _ = rustls::crypto::ring::default_provider().install_default();
    let mut root_store = rustls::RootCertStore::empty();
    root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let tls_cfg = rustls::ClientConfig::builder()
        .with_root_certificates(root_store)
        .with_no_client_auth();
    let connector = tokio_rustls::TlsConnector::from(std::sync::Arc::new(tls_cfg));
    let server_name = rustls::pki_types::ServerName::try_from(cfg.smtp_host.trim().to_string())
        .map_err(|_| format!("invalid SMTP TLS host: {}", cfg.smtp_host))?;

    if cfg.smtp_port == 465 {
        let tls =
            tokio::time::timeout(Duration::from_secs(10), connector.connect(server_name, tcp))
                .await
                .map_err(|_| "SMTP TLS handshake timeout".to_string())?
                .map_err(|e| format!("SMTP TLS handshake failed: {e}"))?;
        let stream = tokio::io::BufStream::new(tls);
        smtp_session_over(stream, cfg, from, subject, body, false).await
    } else {
        // STARTTLS on port 587 (or other non-465 port)
        let mut plain = tokio::io::BufStream::new(tcp);
        let (code, reply) = read_smtp_reply(&mut plain).await?;
        if code / 100 != 2 {
            return Err(format!("SMTP banner error ({code}): {}", reply.trim()));
        }
        smtp_cmd(&mut plain, "EHLO allegedly.local", 2).await?;
        smtp_cmd(&mut plain, "STARTTLS", 2).await?;
        let raw_tcp = plain.into_inner();
        let tls = tokio::time::timeout(
            Duration::from_secs(10),
            connector.connect(server_name, raw_tcp),
        )
        .await
        .map_err(|_| "SMTP STARTTLS handshake timeout".to_string())?
        .map_err(|e| format!("SMTP STARTTLS handshake failed: {e}"))?;
        let stream = tokio::io::BufStream::new(tls);
        smtp_session_over(stream, cfg, from, subject, body, true).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_alert_email_with_all_required_fields() {
        let payload = AlertEmailPayload {
            symbol: "BTC/USD".to_string(),
            condition: "Crossing Up".to_string(),
            target_price: "96,000.00".to_string(),
            trigger_price: "96,025.50".to_string(),
            timestamp_iso: "2026-12-02T18:00:00.000Z".to_string(),
            custom_message: "Breakout above 96k!".to_string(),
            is_test: false,
        };
        let (subject, body) = format_alert_email(&payload);
        assert_eq!(subject, "[Allegedly Alert] BTC/USD Crossing Up 96,000.00");
        assert!(body.contains("Symbol:        BTC/USD"));
        assert!(body.contains("Condition:     Crossing Up"));
        assert!(body.contains("Target Price:  96,000.00"));
        assert!(body.contains("Trigger Price: 96,025.50"));
        assert!(body.contains("Timestamp:     2026-12-02T18:00:00.000Z"));
        assert!(body.contains("Message:       Breakout above 96k!"));
    }

    #[test]
    fn dispatches_resend_and_webhook_against_local_mock_server() {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();

        let server = std::thread::spawn(move || {
            let (mut sock, _) = listener.accept().unwrap();
            let _ = sock.set_read_timeout(Some(Duration::from_secs(2)));
            let mut req_bytes = Vec::new();
            let mut buf = [0u8; 4096];
            while let Ok(n) = sock.read(&mut buf) {
                if n == 0 {
                    break;
                }
                req_bytes.extend_from_slice(&buf[..n]);
                let text = String::from_utf8_lossy(&req_bytes);
                if text.contains("trader@example.com") {
                    break;
                }
            }
            let req = String::from_utf8_lossy(&req_bytes).into_owned();
            assert!(req.contains("POST /emails HTTP/1.1"));
            assert!(req.contains("Authorization: Bearer re_test_123"));
            assert!(req.contains("trader@example.com"));
            assert!(req.contains("BTC/USD"));
            let resp = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 16\r\nConnection: close\r\n\r\n{\"id\":\"em_1234\"}";
            sock.write_all(resp.as_bytes()).unwrap();
            let _ = sock.flush();
        });

        let cfg = AlertEmailConfig {
            enabled: true,
            provider: EmailProviderKind::Resend,
            to_email: "trader@example.com".to_string(),
            from_email: "alerts@example.com".to_string(),
            api_key: "re_test_123".to_string(),
            ..Default::default()
        };
        let payload = AlertEmailPayload {
            symbol: "BTC/USD".to_string(),
            condition: "Crossing".to_string(),
            target_price: "95,000.00".to_string(),
            trigger_price: "95,010.00".to_string(),
            timestamp_iso: "2026-12-02T18:05:00.000Z".to_string(),
            custom_message: "Test cross".to_string(),
            is_test: true,
        };
        let res = dispatch_alert_email(&cfg, &payload, Some(&format!("http://{addr}/emails")))
            .expect("mock resend dispatch should succeed");
        assert!(res.ok);
        assert_eq!(res.provider, "resend");
        server.join().unwrap();
    }
}
