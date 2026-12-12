# Avalon

Avalon is a local-first desktop trading terminal for macOS and Windows. It runs on Rust, Tauri, React, and WebGL2.

![Avalon desktop terminal](docs/assets/avalon-preview.png)

## Features

- **Market Data:** Connect to live Vest Markets, Coinbase, and Kraken feeds, or use the offline simulator.
- **Order Flow:** View Volume Footprint, TPO Market Profile, Order Book Heatmap, Volume Profile, Delta Bubbles, and CVD.
- **Options:** View live Deribit GEX Profile, Expected Move, and Options Dashboard for BTC and ETH.
- **Charting and Studies:** Use multi-chart layouts, drawing tools, alerts, built-in indicators, and sandboxed Luau scripts.
- **Paper Trading and Replay:** Place paper orders on live charts or run historical bar replay.

## Download

Download the macOS or Windows installer from the [Releases](https://github.com/emrisca/Avalon/releases) page.

## Build from Source

Install Node.js 22, pnpm, and the Rust stable toolchain. Then run these commands:

```bash
pnpm install
pnpm build
cargo run --release --manifest-path apps/desktop/src-tauri/Cargo.toml
```

Run the test suite:

```bash
pnpm typecheck
pnpm test
cargo test --workspace --release
```

## Project Layout

| Folder | Contents |
| --- | --- |
| `apps/` | Desktop application and Tauri shell |
| `crates/` | Rust core, market feeds, order flow, studies, replay, and storage |
| `packages/` | Shared UI chrome and IPC client libraries |
| `bend/` | Formal invariant proofs for candle and order-flow logic |
| `schemas/` | FlatBuffers and binary IPC schemas |
| `scripts/` | Build, release, and policy check scripts |
| `docs/` | Architecture notes, specifications, and third-party notices |

## License

Avalon uses the [Apache-2.0](LICENSE) license. See [NOTICE](NOTICE) and [docs/THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md).
