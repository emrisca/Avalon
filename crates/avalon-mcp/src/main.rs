use avalon_mcp::{McpServerState, handle_jsonrpc_line, stdio_enabled};
use std::io::{self, BufRead, Write};
use std::path::PathBuf;

fn main() {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let [flag, data_dir] = args.as_slice() else {
        eprintln!("Usage: avalon-mcp --data-dir <Avalon data directory>");
        std::process::exit(2);
    };
    if flag != "--data-dir" {
        eprintln!("Expected --data-dir");
        std::process::exit(2);
    }
    let data_dir = PathBuf::from(data_dir);
    if !stdio_enabled(&data_dir).unwrap_or(false) {
        eprintln!("Enable local MCP in Avalon Settings before connecting.");
        std::process::exit(1);
    }

    let state = McpServerState {
        data_dir,
        ..Default::default()
    };

    let stdin = io::stdin();
    let stdout = io::stdout();
    let mut out = io::BufWriter::new(stdout.lock());

    for line in stdin.lock().lines() {
        let Ok(raw) = line else {
            break;
        };
        if !stdio_enabled(&state.data_dir).unwrap_or(false) {
            eprintln!("Local MCP access was disabled in Avalon.");
            std::process::exit(1);
        }
        if raw.trim().is_empty() {
            continue;
        }
        if let Some(resp) = handle_jsonrpc_line(&raw, &state) {
            let _ = writeln!(out, "{resp}");
            let _ = out.flush();
        }
    }
}
