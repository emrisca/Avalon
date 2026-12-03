//! Vest Markets public REST client & reusable minimal HTTPS/HTTP 1.1 JSON client
//! backed by `tokio-rustls` + `webpki-roots` (zero OpenSSL, zero `unsafe`, zero floats).

use rustls::pki_types::ServerName;
use serde_json::Value;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_rustls::TlsConnector;

pub const VEST_REST_V2_BASE: &str = "https://server-prod.hz.vestmarkets.com/v2";
pub const VEST_API_GATEWAY_BASE: &str = "https://api-gateway.hz.vestmarkets.com";
pub const VEST_REST_SERVER_HEADER: &str = "xrestservermm";
pub const VEST_REST_SERVER_VALUE: &str = "restserver0";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpJsonResponse {
    pub status: u16,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedUrl {
    https: bool,
    host: String,
    port: u16,
    path_and_query: String,
}

fn parse_url(url: &str) -> Result<ParsedUrl, String> {
    let (https, rest) = if let Some(r) = url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = url.strip_prefix("http://") {
        (false, r)
    } else {
        return Err(format!("unsupported URL scheme: {url}"));
    };
    let (authority, path_and_query) = match rest.find('/') {
        Some(idx) => (&rest[..idx], rest[idx..].to_string()),
        None => (rest, "/".to_string()),
    };
    if authority.is_empty() {
        return Err(format!("missing host in URL: {url}"));
    }
    let (host, port) = if let Some((h, p)) = authority.rsplit_once(':') {
        let port = p
            .parse::<u16>()
            .map_err(|_| format!("invalid port in URL: {url}"))?;
        (h.to_string(), port)
    } else {
        (authority.to_string(), if https { 443 } else { 80 })
    };
    Ok(ParsedUrl {
        https,
        host,
        port,
        path_and_query,
    })
}

fn decode_chunked_body(raw: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut pos = 0;
    while pos < raw.len() {
        let Some(rel_crlf) = raw[pos..].windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let size_line = std::str::from_utf8(&raw[pos..pos + rel_crlf])
            .map_err(|e| format!("invalid chunk size utf8: {e}"))?;
        let size_hex = size_line.split(';').next().unwrap_or("").trim();
        let chunk_len = usize::from_str_radix(size_hex, 16)
            .map_err(|e| format!("invalid chunk size '{size_hex}': {e}"))?;
        pos += rel_crlf + 2;
        if chunk_len == 0 {
            break;
        }
        if pos + chunk_len > raw.len() {
            out.extend_from_slice(&raw[pos..]);
            break;
        }
        out.extend_from_slice(&raw[pos..pos + chunk_len]);
        pos += chunk_len;
        if pos + 2 <= raw.len() && &raw[pos..pos + 2] == b"\r\n" {
            pos += 2;
        }
    }
    Ok(out)
}

fn parse_http_response(raw: &[u8]) -> Result<HttpJsonResponse, String> {
    let Some(header_end) = raw.windows(4).position(|w| w == b"\r\n\r\n") else {
        return Err("malformed HTTP response: missing header terminator".to_string());
    };
    let head_str = std::str::from_utf8(&raw[..header_end])
        .map_err(|e| format!("invalid HTTP header utf8: {e}"))?;
    let mut lines = head_str.split("\r\n");
    let status_line = lines
        .next()
        .ok_or_else(|| "empty HTTP response".to_string())?;
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or_else(|| format!("invalid HTTP status line: {status_line}"))?;

    let mut is_chunked = false;
    for line in lines {
        if let Some((k, v)) = line.split_once(':')
            && k.trim().eq_ignore_ascii_case("transfer-encoding")
            && v.to_ascii_lowercase().contains("chunked")
        {
            is_chunked = true;
        }
    }

    let body_raw = &raw[header_end + 4..];
    let body_bytes = if is_chunked {
        decode_chunked_body(body_raw)?
    } else {
        body_raw.to_vec()
    };
    let body = String::from_utf8_lossy(&body_bytes).into_owned();
    Ok(HttpJsonResponse { status, body })
}

/// Perform an HTTP/1.1 GET or POST request over plain TCP or `rustls` TLS.
pub async fn http_json_request(
    method: &str,
    url: &str,
    headers: &[(&str, &str)],
    body: Option<&str>,
    timeout_dur: Duration,
) -> Result<HttpJsonResponse, String> {
    let parsed = parse_url(url)?;
    let body_bytes = body.map(str::as_bytes).unwrap_or(&[]);

    let mut req = format!(
        "{method} {} HTTP/1.1\r\nHost: {}\r\nUser-Agent: allegedly/0.1\r\nAccept: application/json\r\nConnection: close\r\n",
        parsed.path_and_query, parsed.host
    );
    for (k, v) in headers {
        req.push_str(k);
        req.push_str(": ");
        req.push_str(v);
        req.push_str("\r\n");
    }
    if body.is_some() {
        req.push_str("Content-Type: application/json\r\n");
        req.push_str(&format!("Content-Length: {}\r\n", body_bytes.len()));
    }
    req.push_str("\r\n");

    let addr = format!("{}:{}", parsed.host, parsed.port);
    let tcp = timeout(timeout_dur, TcpStream::connect(&addr))
        .await
        .map_err(|_| format!("connect timeout to {addr}"))?
        .map_err(|e| format!("connect error to {addr}: {e}"))?;

    let mut response_buf = Vec::with_capacity(8192);
    if parsed.https {
        let _ = rustls::crypto::ring::default_provider().install_default();
        let mut root_store = rustls::RootCertStore::empty();
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let tls_cfg = rustls::ClientConfig::builder()
            .with_root_certificates(root_store)
            .with_no_client_auth();
        let connector = TlsConnector::from(Arc::new(tls_cfg));
        let server_name = ServerName::try_from(parsed.host.clone())
            .map_err(|_| format!("invalid TLS server name: {}", parsed.host))?;
        let mut tls = timeout(timeout_dur, connector.connect(server_name, tcp))
            .await
            .map_err(|_| format!("TLS handshake timeout for {}", parsed.host))?
            .map_err(|e| format!("TLS handshake failed for {}: {e}", parsed.host))?;
        tls.write_all(req.as_bytes())
            .await
            .map_err(|e| format!("TLS write header failed: {e}"))?;
        if !body_bytes.is_empty() {
            tls.write_all(body_bytes)
                .await
                .map_err(|e| format!("TLS write body failed: {e}"))?;
        }
        tls.flush()
            .await
            .map_err(|e| format!("TLS flush failed: {e}"))?;
        timeout(timeout_dur, tls.read_to_end(&mut response_buf))
            .await
            .map_err(|_| "HTTP response read timeout".to_string())?
            .map_err(|e| format!("TLS read failed: {e}"))?;
    } else {
        let mut tcp = tcp;
        tcp.write_all(req.as_bytes())
            .await
            .map_err(|e| format!("TCP write header failed: {e}"))?;
        if !body_bytes.is_empty() {
            tcp.write_all(body_bytes)
                .await
                .map_err(|e| format!("TCP write body failed: {e}"))?;
        }
        tcp.flush()
            .await
            .map_err(|e| format!("TCP flush failed: {e}"))?;
        timeout(timeout_dur, tcp.read_to_end(&mut response_buf))
            .await
            .map_err(|_| "HTTP response read timeout".to_string())?
            .map_err(|e| format!("TCP read failed: {e}"))?;
    }

    parse_http_response(&response_buf)
}

/// Blocking wrapper for Tauri commands or synchronous callers.
pub fn http_json_request_blocking(
    method: &str,
    url: &str,
    headers: &[(&str, &str)],
    body: Option<&str>,
    timeout_dur: Duration,
) -> Result<HttpJsonResponse, String> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("failed to build tokio runtime: {e}"))?;
    rt.block_on(http_json_request(method, url, headers, body, timeout_dur))
}

fn encode_query_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

/// Map canonical or user-provided symbol to Vest Markets wire symbol
/// (e.g. `BTC/USD` -> `BTC-PERP`, `AAPL` -> `AAPL-USD-PERP`).
pub fn to_vest_wire_symbol(symbol: &str) -> String {
    let norm = symbol.trim().to_ascii_uppercase();
    if norm.ends_with("-PERP") {
        return norm;
    }
    match norm.as_str() {
        "BTC/USD" | "BTC-USD" | "XBT/USD" | "XBT-USD" => "BTC-PERP".to_string(),
        "ETH/USD" | "ETH-USD" => "ETH-PERP".to_string(),
        "SOL/USD" | "SOL-USD" => "SOL-PERP".to_string(),
        "XRP/USD" | "XRP-USD" => "XRP-PERP".to_string(),
        "DOGE/USD" | "DOGE-USD" => "DOGE-PERP".to_string(),
        "AAPL" | "NVDA" | "MSFT" | "TSLA" | "AMZN" | "META" | "GOOGL" | "AMD" | "SPY" | "QQQ"
        | "IWM" | "COIN" | "MSTR" | "PLTR" => format!("{norm}-USD-PERP"),
        other if other.contains('/') => {
            let base = other.split('/').next().unwrap_or(other);
            format!("{base}-PERP")
        }
        other => other.to_string(),
    }
}

/// Returns true when a Vest Markets WS symbol/channel prefix matches `expected_wire_symbol`
/// (case-insensitive, supporting canonical/wire equivalence).
pub fn vest_symbol_matches(expected_wire_symbol: &str, candidate: &str) -> bool {
    let cand = candidate.trim();
    if cand.is_empty() {
        return false;
    }
    if cand.eq_ignore_ascii_case(expected_wire_symbol) {
        return true;
    }
    to_vest_wire_symbol(cand).eq_ignore_ascii_case(expected_wire_symbol)
}

/// Fetch any public Vest Markets REST endpoint (with `xrestservermm: restserver0` on v2 server-prod).
pub fn fetch_vest_rest_json(endpoint: &str, query: Option<&str>) -> Result<Value, String> {
    let (url, use_mm_header) = match endpoint {
        "exchangeInfo" => (format!("{VEST_REST_V2_BASE}/exchangeInfo"), true),
        "v3/exchangeInfo" => (format!("{VEST_API_GATEWAY_BASE}/v3/exchangeInfo"), false),
        "ticker/latest" => (format!("{VEST_REST_V2_BASE}/ticker/latest"), true),
        "trades" => (
            format!("{VEST_REST_V2_BASE}/trades?{}", query.unwrap_or("")),
            true,
        ),
        "depth" => (
            format!("{VEST_REST_V2_BASE}/depth?{}", query.unwrap_or("")),
            true,
        ),
        "klines" => (
            format!("{VEST_API_GATEWAY_BASE}/v2/klines?{}", query.unwrap_or("")),
            false,
        ),
        "klines/history" => (
            format!(
                "{VEST_API_GATEWAY_BASE}/v2/klines/history?{}",
                query.unwrap_or("")
            ),
            false,
        ),
        other => return Err(format!("unsupported Vest REST endpoint: {other}")),
    };

    let headers: Vec<(&str, &str)> = if use_mm_header {
        vec![(VEST_REST_SERVER_HEADER, VEST_REST_SERVER_VALUE)]
    } else {
        vec![]
    };

    let resp = http_json_request_blocking("GET", &url, &headers, None, Duration::from_secs(10))?;
    if resp.status < 200 || resp.status >= 300 {
        return Err(format!(
            "Vest REST {endpoint} HTTP {}: {}",
            resp.status,
            resp.body.chars().take(240).collect::<String>()
        ));
    }
    serde_json::from_str::<Value>(&resp.body)
        .map_err(|e| format!("Vest REST {endpoint} invalid JSON: {e}"))
}

pub fn build_vest_klines_query(
    symbol: &str,
    interval: &str,
    end_time_ms: Option<i64>,
) -> (&'static str, String) {
    let wire = to_vest_wire_symbol(symbol);
    let base = format!(
        "symbol={}&interval={}",
        encode_query_component(&wire),
        encode_query_component(interval)
    );
    if let Some(end_ms) = end_time_ms {
        ("klines/history", format!("{base}&endTime={end_ms}"))
    } else {
        ("klines", base)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn maps_vest_symbols_and_builds_klines_queries() {
        assert_eq!(to_vest_wire_symbol("BTC/USD"), "BTC-PERP");
        assert_eq!(to_vest_wire_symbol("ETH/USD"), "ETH-PERP");
        assert_eq!(to_vest_wire_symbol("SOL/USD"), "SOL-PERP");
        assert_eq!(to_vest_wire_symbol("AAPL"), "AAPL-USD-PERP");
        assert_eq!(to_vest_wire_symbol("NVDA"), "NVDA-USD-PERP");
        assert_eq!(to_vest_wire_symbol("AAPL-USD-PERP"), "AAPL-USD-PERP");
        assert_eq!(to_vest_wire_symbol("ARB-PERP"), "ARB-PERP");
        assert_eq!(to_vest_wire_symbol("AVAX/USD"), "AVAX-PERP");
        assert!(vest_symbol_matches("BTC-PERP", "BTC/USD"));
        assert!(vest_symbol_matches("AAPL-USD-PERP", "AAPL"));
        assert!(vest_symbol_matches("AAPL-USD-PERP", "aapl-usd-perp"));
        assert!(!vest_symbol_matches("BTC-PERP", "ETH-PERP"));

        assert_eq!(
            build_vest_klines_query("BTC/USD", "1m", None),
            ("klines", "symbol=BTC-PERP&interval=1m".to_string())
        );
        assert_eq!(
            build_vest_klines_query("ETH-PERP", "15m", Some(1_732_500_000_000)),
            (
                "klines/history",
                "symbol=ETH-PERP&interval=15m&endTime=1732500000000".to_string()
            )
        );
    }

    #[tokio::test]
    async fn http_json_client_sends_custom_header_and_decodes_chunked_response() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 2048];
            let n = sock.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).into_owned();
            assert!(req.contains("GET /v2/ticker/latest HTTP/1.1"));
            assert!(req.contains("xrestservermm: restserver0"));
            let body = r#"{"tickers":[{"symbol":"BTC-PERP","markPrice":"95123.50"}]}"#;
            let chunk = format!("{:x}\r\n{body}\r\n0\r\n\r\n", body.len());
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n{chunk}"
            );
            sock.write_all(resp.as_bytes()).await.unwrap();
        });

        let resp = http_json_request(
            "GET",
            &format!("http://{addr}/v2/ticker/latest"),
            &[(VEST_REST_SERVER_HEADER, VEST_REST_SERVER_VALUE)],
            None,
            Duration::from_secs(3),
        )
        .await
        .unwrap();
        assert_eq!(resp.status, 200);
        let json: Value = serde_json::from_str(&resp.body).unwrap();
        assert_eq!(json["tickers"][0]["symbol"], "BTC-PERP");
        server.await.unwrap();
    }
}
