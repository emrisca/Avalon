use avalon_app::AvalonRuntime;
use serde::Serialize;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const MOBILE_HTML: &str = include_str!("mobile_ui.html");
const APPLE_TOUCH_ICON: &[u8] = include_bytes!("../icons/128x128.png");
const MOBILE_ICON_SVG: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="#0b0e14"/><path d="M64 22 104 102H84L64 60 44 102H24Z" fill="#2962ff"/><circle cx="64" cy="92" r="8" fill="#089981"/></svg>"##;
const MANIFEST_JSON: &str = r##"{"name":"Avalon","short_name":"Avalon","start_url":"/","display":"standalone","background_color":"#0b0e14","theme_color":"#0b0e14","icons":[{"src":"/apple-touch-icon.png","sizes":"128x128","type":"image/png","purpose":"any maskable"},{"src":"/icon.svg","sizes":"any","type":"image/svg+xml"}]}"##;

pub const DEFAULT_MOBILE_PORT: u16 = 3847;

#[derive(Debug, Clone, Serialize)]
pub struct MobileServerStatusDto {
    pub running: bool,
    pub port: u16,
    pub lan_ip: String,
    pub url: String,
    pub token: String,
}

struct RunningServer {
    port: u16,
    lan_ip: String,
    token: String,
    stop_flag: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

pub struct MobileServerController {
    inner: Mutex<Option<RunningServer>>,
    workspace_json: Arc<Mutex<String>>,
    pending_actions: Arc<Mutex<Vec<serde_json::Value>>>,
}

impl Default for MobileServerController {
    fn default() -> Self {
        Self::new()
    }
}

impl MobileServerController {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(None),
            workspace_json: Arc::new(Mutex::new("{}".to_string())),
            pending_actions: Arc::new(Mutex::new(Vec::new())),
        }
    }

    pub fn update_workspace_json(&self, json: String) {
        if let Ok(mut guard) = self.workspace_json.lock() {
            *guard = json;
        }
    }

    pub fn drain_drawing_actions(&self) -> Vec<serde_json::Value> {
        if let Ok(mut guard) = self.pending_actions.lock() {
            std::mem::take(&mut *guard)
        } else {
            Vec::new()
        }
    }

    pub fn status(&self) -> MobileServerStatusDto {
        let guard = self.inner.lock().expect("mobile server lock");
        if let Some(s) = guard.as_ref() {
            MobileServerStatusDto {
                running: true,
                port: s.port,
                lan_ip: s.lan_ip.clone(),
                url: format!("http://{}:{}/?t={}", s.lan_ip, s.port, s.token),
                token: s.token.clone(),
            }
        } else {
            let ip = detect_lan_ipv4();
            MobileServerStatusDto {
                running: false,
                port: DEFAULT_MOBILE_PORT,
                lan_ip: ip,
                url: String::new(),
                token: String::new(),
            }
        }
    }

    pub fn start(
        &self,
        requested_port: Option<u16>,
        runtime: Arc<Mutex<AvalonRuntime>>,
        app_handle: AppHandle,
    ) -> Result<MobileServerStatusDto, String> {
        let mut guard = self.inner.lock().expect("mobile server lock");
        if let Some(s) = guard.as_ref() {
            return Ok(MobileServerStatusDto {
                running: true,
                port: s.port,
                lan_ip: s.lan_ip.clone(),
                url: format!("http://{}:{}/?t={}", s.lan_ip, s.port, s.token),
                token: s.token.clone(),
            });
        }

        let base_port = requested_port.unwrap_or(DEFAULT_MOBILE_PORT);
        let listener = TcpListener::bind(("0.0.0.0", base_port))
            .or_else(|_| TcpListener::bind(("0.0.0.0", 0)))
            .map_err(|e| format!("Failed to bind mobile companion port: {e}"))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("Failed to configure listener: {e}"))?;
        let actual_port = listener.local_addr().map(|a| a.port()).unwrap_or(base_port);

        let lan_ip = detect_lan_ipv4();
        let token = generate_session_token();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let stop_clone = stop_flag.clone();
        let token_clone = token.clone();
        let workspace_clone = self.workspace_json.clone();
        let actions_clone = self.pending_actions.clone();

        let handle = thread::Builder::new()
            .name("avalon-mobile-http".into())
            .spawn(move || {
                while !stop_clone.load(Ordering::Relaxed) {
                    match listener.accept() {
                        Ok((stream, _addr)) => {
                            let rt = runtime.clone();
                            let tok = token_clone.clone();
                            let ws = workspace_clone.clone();
                            let acts = actions_clone.clone();
                            let app = app_handle.clone();
                            let _ = thread::Builder::new()
                                .name("avalon-mobile-conn".into())
                                .spawn(move || handle_connection(stream, rt, ws, acts, app, &tok));
                        }
                        Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                            thread::sleep(Duration::from_millis(25));
                        }
                        Err(_) => {
                            thread::sleep(Duration::from_millis(50));
                        }
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn mobile server thread: {e}"))?;

        let url = format!("http://{lan_ip}:{actual_port}/?t={token}");
        *guard = Some(RunningServer {
            port: actual_port,
            lan_ip: lan_ip.clone(),
            token: token.clone(),
            stop_flag,
            thread: Some(handle),
        });

        Ok(MobileServerStatusDto {
            running: true,
            port: actual_port,
            lan_ip,
            url,
            token,
        })
    }

    pub fn stop(&self) -> MobileServerStatusDto {
        let mut guard = self.inner.lock().expect("mobile server lock");
        if let Some(mut srv) = guard.take() {
            srv.stop_flag.store(true, Ordering::SeqCst);
            if let Some(h) = srv.thread.take() {
                let _ = h.join();
            }
        }
        MobileServerStatusDto {
            running: false,
            port: DEFAULT_MOBILE_PORT,
            lan_ip: detect_lan_ipv4(),
            url: String::new(),
            token: String::new(),
        }
    }
}

impl Drop for MobileServerController {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

/// Detects the machine's primary LAN IPv4 address without sending any network packets.
fn detect_lan_ipv4() -> String {
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0")
        && sock.connect("8.8.8.8:80").is_ok()
        && let Ok(addr) = sock.local_addr()
        && addr.ip().is_ipv4()
        && !addr.ip().is_loopback()
    {
        return addr.ip().to_string();
    }
    "127.0.0.1".to_string()
}

fn generate_session_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id() as u128;
    let mixed = nanos ^ (pid.wrapping_mul(0x9E37_79B9_7F4A_7C15));
    format!("{:012x}", (mixed & 0xFFFF_FFFF_FFFF) as u64)
}

fn decode_percent(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(h), Some(l)) = (hex_nibble(bytes[i + 1]), hex_nibble(bytes[i + 2]))
        {
            out.push((h << 4) | l);
            i += 3;
            continue;
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn parse_query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=')
            && k == key
        {
            return Some(decode_percent(v));
        }
    }
    None
}

fn handle_connection(
    mut stream: TcpStream,
    runtime: Arc<Mutex<AvalonRuntime>>,
    workspace_json: Arc<Mutex<String>>,
    pending_actions: Arc<Mutex<Vec<serde_json::Value>>>,
    app_handle: AppHandle,
    expected_token: &str,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));

    let mut buf = vec![0u8; 65536];
    let n = match stream.read(&mut buf) {
        Ok(0) | Err(_) => return,
        Ok(n) => n,
    };
    let req_str = String::from_utf8_lossy(&buf[..n]);
    let (head, body) = req_str
        .split_once("\r\n\r\n")
        .unwrap_or((req_str.as_ref(), ""));
    let mut lines = head.lines();
    let first_line = lines.next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let target = parts.next().unwrap_or("/");
    let (path, query) = target.split_once('?').unwrap_or((target, ""));

    let mut has_cookie_auth = false;
    for line in lines {
        if let Some((name, val)) = line.split_once(':')
            && name.trim().eq_ignore_ascii_case("cookie")
            && val.contains(&format!("avalon_mobile={expected_token}"))
        {
            has_cookie_auth = true;
        }
    }
    let query_token = parse_query_param(query, "t");
    let token_valid = has_cookie_auth || query_token.as_deref() == Some(expected_token);

    // Public PWA assets (manifest & icons must load cleanly for iOS/Android home screen)
    match (method, path) {
        ("GET", "/manifest.webmanifest") => {
            write_response(
                &mut stream,
                "200 OK",
                "application/manifest+json",
                MANIFEST_JSON.as_bytes(),
                None,
            );
            return;
        }
        ("GET", "/apple-touch-icon.png") => {
            write_response(&mut stream, "200 OK", "image/png", APPLE_TOUCH_ICON, None);
            return;
        }
        ("GET", "/icon.svg") => {
            write_response(
                &mut stream,
                "200 OK",
                "image/svg+xml",
                MOBILE_ICON_SVG.as_bytes(),
                None,
            );
            return;
        }
        _ => {}
    }

    if !token_valid {
        let html = "<!doctype html><html><body style='background:#0b0e14;color:#e6e8ee;font-family:-apple-system,sans-serif;padding:32px'><h2>Avalon Mobile</h2><p>Scan the QR code in Avalon Desktop → Settings → Mobile to connect.</p></body></html>";
        write_response(
            &mut stream,
            "401 Unauthorized",
            "text/html; charset=utf-8",
            html.as_bytes(),
            None,
        );
        return;
    }

    let set_cookie = if query_token.as_deref() == Some(expected_token) {
        Some(format!(
            "avalon_mobile={expected_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"
        ))
    } else {
        None
    };

    match (method, path) {
        ("GET", "/") | ("GET", "/index.html") => {
            write_response(
                &mut stream,
                "200 OK",
                "text/html; charset=utf-8",
                MOBILE_HTML.as_bytes(),
                set_cookie.as_deref(),
            );
        }
        ("GET", "/api/state") => {
            let ws_val: serde_json::Value = {
                let raw = workspace_json
                    .lock()
                    .map(|g| g.clone())
                    .unwrap_or_else(|_| "{}".to_string());
                serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({}))
            };
            let json = {
                let rt = runtime.lock().expect("runtime lock");
                serde_json::json!({
                    "status": rt.get_market_data_status(),
                    "account": rt.paper_account_snapshot(),
                    "workspace": ws_val,
                })
            };
            let bytes = serde_json::to_vec(&json).unwrap_or_else(|_| b"{}".to_vec());
            write_response(
                &mut stream,
                "200 OK",
                "application/json",
                &bytes,
                set_cookie.as_deref(),
            );
        }
        ("GET", "/api/vest") => {
            let endpoint = parse_query_param(query, "endpoint").unwrap_or_default();
            let q = parse_query_param(query, "query");
            // Strict allowlist of public read-only Vest REST endpoints
            let allowed = matches!(
                endpoint.as_str(),
                "ticker/latest" | "ticker/24hr" | "klines" | "depth" | "trades" | "exchangeInfo"
            );
            if !allowed {
                write_response(
                    &mut stream,
                    "400 Bad Request",
                    "application/json",
                    br#"{"error":"endpoint not allowed"}"#,
                    None,
                );
                return;
            }
            match avalon_ingest::vest_rest::fetch_vest_rest_json(&endpoint, q.as_deref()) {
                Ok(val) => {
                    let bytes = serde_json::to_vec(&val).unwrap_or_else(|_| b"[]".to_vec());
                    write_response(&mut stream, "200 OK", "application/json", &bytes, None);
                }
                Err(err) => {
                    let msg = serde_json::json!({ "error": err });
                    let bytes = serde_json::to_vec(&msg).unwrap_or_else(|_| b"{}".to_vec());
                    write_response(
                        &mut stream,
                        "502 Bad Gateway",
                        "application/json",
                        &bytes,
                        None,
                    );
                }
            }
        }
        ("POST", "/api/drawings") => {
            let trimmed = body.trim();
            match serde_json::from_str::<serde_json::Value>(trimmed) {
                Ok(val) => {
                    if let Ok(mut guard) = pending_actions.lock() {
                        guard.push(val.clone());
                    }
                    let _ = app_handle.emit("avalon://mobile-drawing-action", val);
                    write_response(
                        &mut stream,
                        "200 OK",
                        "application/json",
                        br#"{"ok":true}"#,
                        None,
                    );
                }
                Err(err) => {
                    let msg =
                        serde_json::json!({ "error": format!("invalid drawing payload: {err}") });
                    let bytes = serde_json::to_vec(&msg).unwrap_or_else(|_| b"{}".to_vec());
                    write_response(
                        &mut stream,
                        "400 Bad Request",
                        "application/json",
                        &bytes,
                        None,
                    );
                }
            }
        }
        _ => {
            write_response(
                &mut stream,
                "404 Not Found",
                "text/plain",
                b"Not Found",
                None,
            );
        }
    }
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    set_cookie: Option<&str>,
) {
    let mut header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n",
        body.len()
    );
    if let Some(cookie) = set_cookie {
        header.push_str(&format!("Set-Cookie: {cookie}\r\n"));
    }
    header.push_str("\r\n");
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}
