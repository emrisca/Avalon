//! Local read-only Model Context Protocol (MCP) server for Avalon (WP-5, ADR-0011).
//!
//! Safety & privacy invariants:
//! - Disabled by default (`McpConfig::default().enabled == false`, SV-01 zero open sockets at boot).
//! - Localhost-only (`127.0.0.1` / `::1`) or `stdio` transport; non-loopback binds are rejected.
//! - Strictly read-only for execution: NEVER exposes live order placement, cancel, or credentials.

use avalon_storage::{OhlcBarE9, parse_timeframe_ns, resample_ohlc_bars, resample_parquet_bars};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};

pub const MCP_PROTOCOL_VERSION: &str = "2024-11-05";
pub const ANALYSIS_REPORT_FILE: &str = "mcp-postmortem.json";
pub const MCP_SERVER_NAME: &str = "avalon-mcp";
pub const MCP_SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");

fn opt_in_path(data_dir: &Path) -> PathBuf {
    data_dir.join("mcp.enabled")
}

pub fn stdio_enabled(data_dir: &Path) -> std::io::Result<bool> {
    match std::fs::symlink_metadata(opt_in_path(data_dir)) {
        Ok(metadata) => Ok(metadata.is_file()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(err) => Err(err),
    }
}

pub fn set_stdio_enabled(data_dir: &Path, enabled: bool) -> std::io::Result<()> {
    let path = opt_in_path(data_dir);
    if enabled {
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .map(drop)
            .or_else(|err| match err.kind() {
                std::io::ErrorKind::AlreadyExists if stdio_enabled(data_dir)? => Ok(()),
                _ => Err(err),
            })
    } else {
        std::fs::remove_file(path).or_else(|err| match err.kind() {
            std::io::ErrorKind::NotFound => Ok(()),
            _ => Err(err),
        })
    }
}

/// Configuration for the optional local MCP server (`workspace.toml` `[mcp]` section).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct McpConfig {
    pub enabled: bool,
    pub bind_addr: String,
}

impl Default for McpConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            bind_addr: "127.0.0.1:0".to_string(),
        }
    }
}

impl McpConfig {
    /// Enforce localhost-only binding (`127.0.0.1` or `::1`) so `0.0.0.0` is never accepted.
    pub fn validate_bind_addr(&self) -> Result<SocketAddr, String> {
        let addr: SocketAddr = self
            .bind_addr
            .parse()
            .map_err(|e| format!("invalid MCP bind address '{}': {e}", self.bind_addr))?;
        if !addr.ip().is_loopback() {
            return Err(format!(
                "MCP server must bind loopback only (127.0.0.1 or ::1), got {}",
                addr.ip()
            ));
        }
        Ok(addr)
    }
}

#[derive(Debug, Clone, Default)]
pub struct McpServerState {
    pub data_dir: PathBuf,
    pub active_symbol: String,
    pub active_provider: String,
    pub active_timeframe: String,
    pub sample_bars: Vec<OhlcBarE9>,
}

/// Strictly read-only v1 tool manifest (zero OMS/execution mutation tools).
pub fn tool_manifest() -> Value {
    json!([
        {
            "name": "avalon_get_chart_state",
            "description": "Read active symbol, provider, timeframe, and workspace state.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        },
        {
            "name": "avalon_search_symbols",
            "description": "Search built-in crypto, equity, continuous futures (.v.0/.c.0/.n.0), and FRED macro (FRED:*) symbols.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string" }
                },
                "required": ["query"],
                "additionalProperties": false
            }
        },
        {
            "name": "avalon_get_bars",
            "description": "Fetch OHLCV bars from local cache or resample a local .parquet vault file on demand.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "symbol": { "type": "string" },
                    "timeframe": { "type": "string" },
                    "parquet_path": { "type": "string" },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 5000 }
                },
                "required": ["timeframe"],
                "additionalProperties": false
            }
        },
        {
            "name": "avalon_get_orderflow_summary",
            "description": "Query read-only orderflow delta, stacked imbalances, and unfinished auctions from a recorded .atvault file.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "atvault_path": { "type": "string" },
                    "instrument_id": { "type": "integer", "minimum": 0 },
                    "entry_ns": { "type": "integer" },
                    "interval_ns": { "type": "integer", "minimum": 1 },
                    "tick_size_e9": { "type": "integer", "minimum": 1 },
                    "lookback_bars": { "type": "integer", "minimum": 1, "maximum": 100 }
                },
                "required": ["atvault_path", "instrument_id", "entry_ns", "interval_ns", "tick_size_e9"],
                "additionalProperties": false
            }
        },
        {
            "name": "avalon_get_backtest_postmortem",
            "description": "Read a saved research run manifest or the latest replay analysis explicitly saved for local MCP.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "run_id": { "type": "string" },
                    "latest_analysis": { "type": "boolean" }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "avalon_run_study",
            "description": "Validate and run a sandboxed read-only built-in or Luau study script, returning a StudyVisualArtifact.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string" },
                    "builtin": { "type": "string", "enum": ["sma", "ema", "wilder_rsi", "vwap", "cvd", "footprint_delta"] },
                    "period": { "type": "integer", "minimum": 1, "maximum": 500 },
                    "luau_script": { "type": "string" },
                    "closes": { "type": "array", "items": { "type": "number" } }
                },
                "required": ["id", "closes"],
                "additionalProperties": true
            }
        }
    ])
}

const KNOWN_SYMBOLS: &[(&str, &str, &str)] = &[
    ("BTC/USD", "Crypto", "Kraken / Coinbase / Vest"),
    ("ETH/USD", "Crypto", "Kraken / Coinbase / Vest"),
    ("SOL/USD", "Crypto", "Kraken / Coinbase / Vest"),
    ("ES.v.0", "Continuous Futures", "Databento Volume Roll"),
    ("NQ.v.0", "Continuous Futures", "Databento Volume Roll"),
    ("CL.c.0", "Continuous Futures", "Databento Calendar Roll"),
    ("FRED:DGS10", "Macro / Public Official", "FRED 10Y Treasury"),
    ("FRED:CPIAUCSL", "Macro / Public Official", "FRED US CPI"),
    (
        "FRED:FEDFUNDS",
        "Macro / Public Official",
        "FRED Fed Funds Rate",
    ),
    (
        "FRED:T10Y2Y",
        "Macro / Public Official",
        "FRED 10Y-2Y Spread",
    ),
    (
        "FRED:UNRATE",
        "Macro / Public Official",
        "FRED Unemployment Rate",
    ),
    ("AAPL", "Equities", "Vest / SEC EDGAR"),
    ("NVDA", "Equities", "Vest / SEC EDGAR"),
];

fn dispatch_tool(name: &str, args: &Value, state: &McpServerState) -> Result<Value, (i32, String)> {
    match name {
        "avalon_get_chart_state" => Ok(json!({
            "symbol": (!state.active_symbol.is_empty()).then_some(&state.active_symbol),
            "provider": (!state.active_provider.is_empty()).then_some(&state.active_provider),
            "timeframe": (!state.active_timeframe.is_empty()).then_some(&state.active_timeframe),
            "execution_mode": "read_only_mcp",
            "live_orders_exposed": false
        })),
        "avalon_search_symbols" => {
            let q = args
                .get("query")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_ascii_uppercase();
            let mut matches: Vec<Value> = KNOWN_SYMBOLS
                .iter()
                .filter(|(sym, cls, desc)| {
                    q.is_empty()
                        || sym.to_ascii_uppercase().contains(&q)
                        || cls.to_ascii_uppercase().contains(&q)
                        || desc.to_ascii_uppercase().contains(&q)
                })
                .map(
                    |(sym, cls, desc)| json!({ "symbol": sym, "asset_class": cls, "source": desc }),
                )
                .collect();
            if let Some(fred_id) = avalon_ingest::parse_fred_symbol(&q) {
                let sym = format!("FRED:{fred_id}");
                if !matches.iter().any(|m| m["symbol"] == sym) {
                    matches.push(json!({
                        "symbol": sym,
                        "asset_class": "Macro / Public Official",
                        "source": "FRED Public CSV"
                    }));
                }
            } else if let Some(cont) = avalon_ingest::parse_continuous_symbol(&q)
                && !matches.iter().any(|m| m["symbol"] == q)
            {
                matches.push(json!({
                    "symbol": q,
                    "asset_class": "Continuous Futures",
                    "source": format!("Databento ({:?})", cont.rule)
                }));
            }
            Ok(json!({ "matches": matches }))
        }
        "avalon_get_bars" => {
            let tf = args
                .get("timeframe")
                .and_then(Value::as_str)
                .ok_or((-32602, "missing timeframe".to_string()))?;
            let interval_ns =
                parse_timeframe_ns(tf).map_err(|e| (-32602, format!("invalid timeframe: {e}")))?;
            let limit = args
                .get("limit")
                .and_then(Value::as_u64)
                .unwrap_or(500)
                .min(5_000) as usize;
            let bars = if let Some(pq_str) = args.get("parquet_path").and_then(Value::as_str) {
                let path = PathBuf::from(pq_str);
                resample_parquet_bars(&path, i64::MIN, i64::MAX, interval_ns, 0)
                    .map_err(|e| (-32000, format!("parquet resample failed: {e}")))?
            } else {
                resample_ohlc_bars(&state.sample_bars, interval_ns, 0)
                    .map_err(|e| (-32000, format!("resample failed: {e}")))?
            };
            let trimmed: Vec<OhlcBarE9> = if bars.len() > limit {
                bars[bars.len() - limit..].to_vec()
            } else {
                bars
            };
            Ok(json!({ "timeframe": tf, "count": trimmed.len(), "bars": trimmed }))
        }
        "avalon_get_orderflow_summary" => {
            let path_str = args
                .get("atvault_path")
                .and_then(Value::as_str)
                .ok_or((-32602, "missing atvault_path".to_string()))?;
            let instrument_id =
                args.get("instrument_id")
                    .and_then(Value::as_u64)
                    .ok_or((-32602, "missing instrument_id".to_string()))? as u32;
            let entry_ns = args
                .get("entry_ns")
                .and_then(Value::as_i64)
                .ok_or((-32602, "missing entry_ns".to_string()))?;
            let interval_ns = args
                .get("interval_ns")
                .and_then(Value::as_i64)
                .ok_or((-32602, "missing interval_ns".to_string()))?;
            let tick_size_e9 = args
                .get("tick_size_e9")
                .and_then(Value::as_i64)
                .ok_or((-32602, "missing tick_size_e9".to_string()))?;
            let lookback = args
                .get("lookback_bars")
                .and_then(Value::as_i64)
                .unwrap_or(5);
            let res = avalon_replay::analytics::pre_entry_orderflow_from_atvault(
                std::path::Path::new(path_str),
                avalon_core::InstrumentId(instrument_id),
                entry_ns,
                interval_ns,
                tick_size_e9,
                lookback,
            );
            Ok(serde_json::to_value(res).unwrap_or_else(|_| json!({ "status": "error" })))
        }
        "avalon_get_backtest_postmortem" => {
            if args.get("latest_analysis") == Some(&Value::Bool(true)) {
                if args.get("run_id").is_some() {
                    return Err((-32602, "choose latest_analysis or run_id".into()));
                }
                let file = std::fs::File::open(state.data_dir.join(ANALYSIS_REPORT_FILE))
                    .map_err(|err| (-32000, format!("no saved replay analysis: {err}")))?;
                return serde_json::from_reader(std::io::BufReader::new(file))
                    .map_err(|err| (-32000, format!("invalid replay analysis: {err}")));
            }
            let research_dir = state.data_dir.join("research");
            if let Some(run_id) = args.get("run_id").and_then(Value::as_str) {
                if run_id.len() != 32 || !run_id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                    return Err((-32602, "invalid run_id".to_string()));
                }
                let req_path = research_dir.join(run_id).join("request.json");
                let text = std::fs::read_to_string(&req_path)
                    .map_err(|e| (-32000, format!("run not found: {e}")))?;
                let parsed: Value = serde_json::from_str(&text)
                    .map_err(|e| (-32000, format!("invalid run json: {e}")))?;
                return Ok(json!({ "run_id": run_id, "manifest": parsed }));
            }
            let mut runs = Vec::new();
            if let Ok(entries) = std::fs::read_dir(&research_dir) {
                for entry in entries.flatten() {
                    if let Some(name) = entry.file_name().to_str() {
                        runs.push(name.to_string());
                    }
                }
            }
            runs.sort();
            Ok(json!({ "research_dir": research_dir.to_string_lossy(), "runs": runs }))
        }
        "avalon_run_study" => {
            let req: avalon_studies::StudyRunRequest = serde_json::from_value(args.clone())
                .map_err(|e| (-32602, format!("invalid study request: {e}")))?;
            let pool = avalon_studies::GlobalStudyMemoryPool::default();
            let resp = avalon_studies::evaluate_study_request(&pool, &req)
                .map_err(|e| (-32000, format!("study execution failed: {e}")))?;
            serde_json::to_value(resp)
                .map_err(|e| (-32000, format!("study serialization failed: {e}")))
        }
        _ => Err((-32601, format!("unknown or unauthorized tool: {name}"))),
    }
}

/// Process one JSON-RPC 2.0 MCP line and return a serialized JSON-RPC response (or `None` for notifications).
pub fn handle_jsonrpc_line(line: &str, state: &McpServerState) -> Option<String> {
    let req: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(e) => {
            return Some(
                json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32700, "message": format!("parse error: {e}") }
                })
                .to_string(),
            );
        }
    };
    let id = req.get("id").cloned();
    let method = req.get("method").and_then(Value::as_str).unwrap_or("");

    // Notifications (no id) require no response.
    if id.is_none() && method.starts_with("notifications/") {
        return None;
    }
    let resp_id = id.unwrap_or(Value::Null);

    let resp = match method {
        "initialize" => json!({
            "jsonrpc": "2.0",
            "id": resp_id,
            "result": {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": { "name": MCP_SERVER_NAME, "version": MCP_SERVER_VERSION }
            }
        }),
        "ping" => json!({
            "jsonrpc": "2.0",
            "id": resp_id,
            "result": {}
        }),
        "tools/list" => json!({
            "jsonrpc": "2.0",
            "id": resp_id,
            "result": { "tools": tool_manifest() }
        }),
        "tools/call" => {
            let params = req.get("params").unwrap_or(&Value::Null);
            let tool_name = params.get("name").and_then(Value::as_str).unwrap_or("");
            let args = params.get("arguments").unwrap_or(&Value::Null);
            match dispatch_tool(tool_name, args, state) {
                Ok(payload) => json!({
                    "jsonrpc": "2.0",
                    "id": resp_id,
                    "result": {
                        "content": [{ "type": "text", "text": payload.to_string() }],
                        "isError": false
                    }
                }),
                Err((code, message)) => json!({
                    "jsonrpc": "2.0",
                    "id": resp_id,
                    "error": { "code": code, "message": message }
                }),
            }
        }
        _ => json!({
            "jsonrpc": "2.0",
            "id": resp_id,
            "error": { "code": -32601, "message": format!("method not found: {method}") }
        }),
    };
    Some(resp.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sv01_mcp_disabled_by_default_and_rejects_non_loopback_binds() {
        let cfg = McpConfig::default();
        assert!(
            !cfg.enabled,
            "MCP server must be disabled by default (SV-01)"
        );
        assert!(cfg.validate_bind_addr().is_ok());

        let bad = McpConfig {
            enabled: true,
            bind_addr: "0.0.0.0:7878".into(),
        };
        assert!(bad.validate_bind_addr().is_err());

        let lan = McpConfig {
            enabled: true,
            bind_addr: "192.168.1.50:7878".into(),
        };
        assert!(lan.validate_bind_addr().is_err());
    }

    #[test]
    fn security_manifest_contains_zero_oms_or_execution_mutation_tools() {
        let state = McpServerState::default();
        let list_raw =
            handle_jsonrpc_line(r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#, &state)
                .unwrap();
        let list: Value = serde_json::from_str(&list_raw).unwrap();
        let tools = list["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 6);

        let forbidden = [
            "order",
            "cancel",
            "execute",
            "trade",
            "broker",
            "credential",
            "keychain",
            "arm",
        ];
        for tool in tools {
            let name = tool["name"].as_str().unwrap().to_ascii_lowercase();
            let tokens: Vec<&str> = name.split('_').collect();
            for bad in forbidden {
                assert!(
                    !tokens.contains(&bad),
                    "forbidden execution keyword '{bad}' found in MCP tool '{name}'"
                );
            }
        }

        // Calling an unauthorized execution tool fails closed with -32601
        let err_raw = handle_jsonrpc_line(
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"avalon_place_order","arguments":{}}}"#,
            &state,
        )
        .unwrap();
        let err: Value = serde_json::from_str(&err_raw).unwrap();
        assert_eq!(err["error"]["code"], -32601);
    }

    #[test]
    fn end_to_end_stdio_queries_return_structured_json_fast() {
        let state = McpServerState {
            active_symbol: "BTC/USD".into(),
            active_provider: "kraken_ws_v2".into(),
            active_timeframe: "5m".into(),
            ..Default::default()
        };
        let init: Value = serde_json::from_str(
            &handle_jsonrpc_line(r#"{"jsonrpc":"2.0","id":1,"method":"initialize"}"#, &state)
                .unwrap(),
        )
        .unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "avalon-mcp");

        let search: Value = serde_json::from_str(
            &handle_jsonrpc_line(
                r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"avalon_search_symbols","arguments":{"query":"FRED:DGS10"}}}"#,
                &state,
            )
            .unwrap(),
        )
        .unwrap();
        let text = search["result"]["content"][0]["text"].as_str().unwrap();
        assert!(text.contains("FRED:DGS10"));
        assert!(text.contains("Macro / Public Official"));
    }
}
