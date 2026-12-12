use reqwest::{Client, Method, Url, redirect::Policy};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::BTreeMap, sync::OnceLock, time::Duration};

const RESPONSE_LIMIT: usize = 4_000_000;
static HTTP: OnceLock<Result<Client, reqwest::Error>> = OnceLock::new();

#[derive(Deserialize)]
pub struct LiveRequest {
    origin: String,
    token: String,
    endpoint: Endpoint,
    strategy: Option<String>,
    #[serde(default)]
    query: BTreeMap<String, String>,
    body: Option<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Endpoint {
    Status,
    Strategies,
    Positions,
    Trades,
    Strategy,
    Sql,
    Restart,
    Promote,
    Rollback,
    PauseAll,
    Parity,
}

fn target(request: &LiveRequest) -> Result<(Method, Url), String> {
    let mut url = Url::parse(&request.origin).map_err(|_| "Enter a valid Compaq URL.")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Enter an HTTP(S) origin without a path or credentials.".into());
    }
    let (method, path) = match request.endpoint {
        Endpoint::PauseAll => (Method::POST, "strategies/pause-all"),
        Endpoint::Parity => (Method::GET, "strategies"),
        Endpoint::Status => (Method::GET, "status"),
        Endpoint::Strategies => (Method::GET, "strategies"),
        Endpoint::Positions => (Method::GET, "positions"),
        Endpoint::Trades => (Method::GET, "trades"),
        Endpoint::Strategy => (Method::PATCH, "strategies"),
        Endpoint::Sql => (Method::POST, "sql"),
        Endpoint::Restart => (Method::POST, "service/restart"),
        Endpoint::Promote => (Method::POST, "strategies/promote"),
        Endpoint::Rollback => (Method::POST, "strategies"),
    };
    let base = if matches!(request.endpoint, Endpoint::PauseAll | Endpoint::Parity) {
        "/api"
    } else {
        "/api/live"
    };
    url.set_path(&format!("{base}/{path}"));
    if matches!(
        request.endpoint,
        Endpoint::Strategy | Endpoint::Rollback | Endpoint::Parity
    ) {
        let id = request
            .strategy
            .as_deref()
            .filter(|id| {
                !id.is_empty()
                    && id.len() <= 100
                    && id.bytes().all(|byte| {
                        byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_'
                    })
            })
            .ok_or("Invalid live strategy ID.")?;
        let mut segments = url.path_segments_mut().map_err(|_| "Invalid Compaq URL.")?;
        segments.push(id);
        if matches!(request.endpoint, Endpoint::Rollback) {
            segments.push("rollback");
        } else if matches!(request.endpoint, Endpoint::Parity) {
            segments.push("parity");
        }
    }
    if matches!(request.endpoint, Endpoint::Trades) && !request.query.is_empty() {
        url.query_pairs_mut().extend_pairs(request.query.iter());
    }
    Ok((method, url))
}

#[tauri::command]
pub async fn live_desk_request(payload: LiveRequest) -> Result<Value, String> {
    let (method, url) = target(&payload)?;
    let client = HTTP
        .get_or_init(|| {
            Client::builder()
                .no_proxy()
                .redirect(Policy::none())
                .connect_timeout(Duration::from_secs(3))
                .build()
        })
        .as_ref()
        .map_err(|_| "Could not initialize the Live Desk HTTP client.")?;
    let timeout = match payload.endpoint {
        Endpoint::Promote | Endpoint::Rollback => 125,
        Endpoint::Strategy => 70,
        Endpoint::Restart | Endpoint::PauseAll => 50,
        _ => 6,
    };
    let mut builder = client
        .request(method, url)
        .timeout(Duration::from_secs(timeout));
    if !payload.token.is_empty() {
        builder = builder.bearer_auth(payload.token);
    }
    if let Some(body) = payload.body {
        builder = builder.json(&body);
    }
    let mut response = builder.send().await.map_err(|error| {
        if error.is_timeout() {
            "The Compaq request timed out."
        } else {
            "Could not reach the Compaq API."
        }
    })?;
    let status = response.status();
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read the Compaq response.")?
    {
        if bytes.len() + chunk.len() > RESPONSE_LIMIT {
            return Err("The Compaq response exceeds the size limit.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let data: Value = serde_json::from_slice(&bytes)
        .map_err(|_| format!("The Compaq API returned an invalid response (HTTP {status})."))?;
    if !status.is_success() {
        let error = data
            .get("detail")
            .or_else(|| data.get("error"))
            .and_then(Value::as_str)
            .map(str::to_owned)
            .unwrap_or_else(|| format!("Compaq request failed (HTTP {status})."));
        return Err(
            if data.get("rolled_back").and_then(Value::as_bool) == Some(true) {
                let restored = if error.contains("service recovery failed") {
                    "Previous strategy and config restored."
                } else {
                    "Rolled back cleanly."
                };
                format!("{restored} {error}")
            } else {
                error
            },
        );
    }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Write},
        net::TcpListener,
        thread,
    };

    fn status_request(origin: String) -> LiveRequest {
        LiveRequest {
            origin,
            token: "fixture-token".into(),
            endpoint: Endpoint::Status,
            strategy: None,
            query: BTreeMap::new(),
            body: None,
        }
    }

    #[test]
    fn local_control_request_sends_token_and_decodes_json() {
        check_token(Endpoint::Status, "GET /api/live/status HTTP/1.1");
        check_token(
            Endpoint::PauseAll,
            "POST /api/strategies/pause-all HTTP/1.1",
        );
        let mut req = status_request("http://localhost:8766".into());
        req.endpoint = Endpoint::Parity;
        req.strategy = Some("test_rule".into());
        assert_eq!(
            target(&req).unwrap().1.path(),
            "/api/strategies/test_rule/parity"
        );
    }

    fn check_token(endpoint: Endpoint, expected: &'static str) {
        let listener = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let mut lines = BufReader::new(&stream).lines();
            assert_eq!(lines.next().unwrap().unwrap(), expected);
            let headers: Vec<_> = lines
                .map(Result::unwrap)
                .take_while(|line| !line.is_empty())
                .collect();
            assert!(
                headers
                    .iter()
                    .any(|line| line == "authorization: Bearer fixture-token")
            );
            write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: 15\r\nConnection: close\r\n\r\n{{\"active\":true}}").unwrap();
        });
        let mut request = status_request(origin);
        request.endpoint = endpoint;
        let result = tauri::async_runtime::block_on(live_desk_request(request)).unwrap();
        assert_eq!(result["active"], true);
        server.join().unwrap();
    }

    #[test]
    fn rejects_credentials_base_paths_and_invalid_strategy_ids() {
        for origin in [
            "file:///tmp",
            "http://user@localhost:8766",
            "https://host/api",
            "https://host?x=1",
        ] {
            assert!(target(&status_request(origin.into())).is_err());
        }
        let mut request = status_request("https://comapaq.local:8766".into());
        request.endpoint = Endpoint::Strategy;
        request.strategy = Some("../sql".into());
        assert!(target(&request).is_err());
        request.strategy = Some("amt_va_reclaim".into());
        let (method, url) = target(&request).unwrap();
        assert_eq!(method, Method::PATCH);
        assert_eq!(url.path(), "/api/live/strategies/amt_va_reclaim");
        request.endpoint = Endpoint::Rollback;
        let (method, url) = target(&request).unwrap();
        assert_eq!(method, Method::POST);
        assert_eq!(url.path(), "/api/live/strategies/amt_va_reclaim/rollback");
        request.endpoint = Endpoint::Promote;
        assert_eq!(
            target(&request).unwrap().1.path(),
            "/api/live/strategies/promote"
        );
    }
}
