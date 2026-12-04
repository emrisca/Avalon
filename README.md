# Allegedly

"Allegedly a trading terminal."

Allegedly is a free, open-source (`Apache-2.0`), local-first desktop trading terminal for macOS (`arm64` and `x86_64`) and Windows 10/11 (`x64`). The roadmap defers Linux support until after `v1.0`. The terminal pairs uncluttered TradingView-style charting tools with fixed-point order-flow profiles, a Canvas2D DOM ladder, deterministic replay, a sandboxed paper OMS, and formally verified Bend 2.0 financial invariants.

## Screenshots

### Main chart terminal, drawing tools, and watchlist

![Allegedly main terminal showing BTC/USD chart, drawing toolbar, floating favorites bar, and watchlist](./docs/assets/allegedly-main.png)

### Order Book (Canvas2D DOM Ladder and Time and Sales)

![Allegedly chart alongside the Canvas2D DOM Ladder and Time and Sales panel](./docs/assets/allegedly-orderbook.png)

### Object Tree and Data Window

![Allegedly Object Tree and Data Window panel listing active chart objects](./docs/assets/allegedly-object-tree.png)

## Current progress

Allegedly has completed `Phases 0-5`, passed the Apple M2 Stage D `v0.1` Red-Team audit, and ships automated **macOS** (Apple Silicon & Intel) and **Windows** (`x64`) GitHub Releases (`v0.1.0+`) with signed Ed25519 in-app updates.

### Completed baseline & shipped features

- **Releases & in-app updater (`.github/workflows/release.yml`):** Automated macOS (`aarch64-apple-darwin`, `x86_64-apple-darwin`, ad-hoc bundle signed and `codesign`-verified) and Windows (`x86_64-pc-windows-msvc` NSIS + MSI) releases with `SHA256SUMS.txt` and Ed25519-signed `latest.json` updater metadata. Includes an in-app update prompt dialog and **Settings → Updates** section (`Check for Updates` + auto-check controls).
- **Live public feeds & stitched history:** Supports **Vest Markets** (perps + equities, with async non-blocking REST `/v2/klines`, `/v2/depth`, `/v2/trades` backfills and live WS ticker/L2 updates), **Coinbase** (Advanced Trade WS + paginated REST), **Kraken** (Spot WS v2 + CRC32 book verification), and offline **Paper / Sim** (zero outbound sockets at boot, `SV-01`). When Vest perp history ends to the left, Allegedly seamlessly stitches older **Coinbase** daily/intraday candles with a low-profile on-chart divider (`← Coinbase · Vest →`) and corner indicator, backed by IndexedDB + LRU caching and parallel page fetches.
- **Order-flow suite (`v0.1.9`–`v0.1.12`):** WebGL2 **Order Book Heatmap**, **Large Trade Bubbles** (sub-bar timestamp X-projection + customizable settings), **6-column SuperDOM** with live **Pulling & Stacking** + Session Volume-at-Price, **Footprint Pro** (Diagonal & Stacked Imbalances, Unfinished Auctions, Intra-Bar Max/Min Delta + CVD summary table), and a dedicated **Time & Sales Live Tape** drawer (`Order | DOM | Tape`).
- **Desktop shell, theming & popups:** Clean obsidian dark theme, light mode, and a **Custom Appearance** editor in **Settings → Appearance** with live color pickers for all 8 app shell tokens ([`docs/UI-SYSTEM.md`](./docs/UI-SYSTEM.md)). Every modal dialog is draggable with zero background blur/dimming so you can see chart and theme changes live behind it.
- **Charting, indicators, and drawings:** `21` chart bar types, multi-pane oscillators, VWAP Key Levels, Trading Sessions, TPO Market Profile, Fixed Range & Anchored Volume Profile, and a centered Indicators dialog. Includes aligned left-rail tool flyouts, `Esc`-to-exit without deleting in-progress drawings, wick/body magnet snapping, Undo/Redo, R:R position tool, rebuilt Alerts (sound, email, phone), Object Tree, DOM Ladder, and Paper OMS drawers.
- **Formally verified Bend 2.0 financial core (`bend/`):** Pure, zero-float (`Nat`) candle aggregation, volume conservation, Vest ↔ Coinbase stitch boundary, and order-flow invariants (diagonal & stacked imbalance, unfinished auction, sweep window) in [`bend/allegedly_core.bend`](./bend/allegedly_core.bend), specified in [`bend/LAWS.bend`](./bend/LAWS.bend) and machine-proved in [`bend/PROOF.bend`](./bend/PROOF.bend) against Bend 2.0's Lean-proven kernel (`pnpm bend:verdict` → `ALL PROOFS CHECK`), compiled to ES module [`bend/dist/allegedly_core.mjs`](./bend/dist/allegedly_core.mjs) and exercised in Vitest.
- **Rust core and storage:** Nine production crates (`core`, `ipc`, `ingest`, `storage`, `orderflow`, `replay`, `studies`, `oms`, `app`) implementing `i64`/`i128` fixed-point math (`SV-08`), `ALG2` binary IPC, `.atvault` Zstd-3 archives, Parquet compaction, 16-ary Dyadic VRVP, `u128` TPO, sandboxed Luau studies (`<= 64 MiB` global pool), and SQLite WAL Paper OMS (`paper_oms.sqlite`).

### Remaining open items

- **Hardware & soak verification:** Windows 10/11 WebView2 runtime timing, Intel macOS APFS `fullfsync`, 10-chart memory profiling, CME `.dbn.zst` fixture, and long-running public feed soak remain open (see [`docs/08-Dashboards/Unverified-Claims.md`](./docs/08-Dashboards/Unverified-Claims.md)).
- **Engine & studies backlog:** Typed multi-series Luau study output, broader strategy APIs, and OS Keychain storage for provider/alert credentials (see [`docs/02-Research/OpenMarket-Gap-Analysis.md`](./docs/02-Research/OpenMarket-Gap-Analysis.md)).
- **QuantPad-inspired roadmap ([`docs/05-Roadmap/QuantPad-Adoption-Plan.md`](./docs/05-Roadmap/QuantPad-Adoption-Plan.md), [`ADR-0011`](./docs/04-Architecture/ADRs/0011-pine-runner-sidecar-and-local-mcp.md)):** 7 phased work packages (`WP-1`–`WP-7`) covering SuperDOM tick grouping (`1/2/5/10`) & book table, unified `StudyVisualArtifact` contract, process-isolated `AGPL-3.0-only` Pine Script runner sidecar, replay session & pre-entry order-flow post-mortems, opt-in local `allegedly-mcp` server, `$0` FRED/SEC EDGAR feeds + Databento continuous futures (`.v.0`/`.c.0`/`.n.0`/`.FUT`), and local Parquet on-demand timeframe resampling.
- **Later milestones ([`docs/05-Roadmap/Milestones.md`](./docs/05-Roadmap/Milestones.md)):** `v0.2` adds Wasmtime Studies, native pop-out windows, `.dbn.zst`/`.bi5` importers, Alpaca/tastytrade paper adapters, and notarized/Authenticode-signed releases. `v0.5` adds live retail brokers, multi-day `CompositeTpoRow`, and 24h `.atdepth` heatmaps. `v1.0` completes GA and trademark clearance (`RK-04`), and Linux ships after `v1.0`.

## Quick start for local development

Set `CARGO_TARGET_DIR` outside the repository folder so Rust build files stay out of the Obsidian vault index.

```bash
export CARGO_TARGET_DIR="$HOME/.cache/allegedly-target"

# 1. Run static CI safety guards
bash scripts/ci/check-no-floats.sh
bash scripts/ci/check-no-legacy-prefix.sh
node scripts/ci/check-npm-policy.mjs

# 2. Verify Bend 2.0 formal proofs & rebuild ES module
pnpm bend:verdict
pnpm bend:build

# 3. Verify Rust workspace and Tauri shell
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --release
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml -- -D warnings

# 4. Verify frontend packages
pnpm install
pnpm typecheck
pnpm test
pnpm test:a11y
pnpm build

# 5. Cut a new macOS + Windows release
pnpm release:version 0.1.3
```

Run the optional read-only public market-data soak (zero credentials, zero trading) with:

```bash
cargo run --release -p allegedly-ingest --bin live_soak -- --duration-secs 45
```

## Repository structure

| Path | Contents | Status |
|---|---|---|
| `crates/allegedly-*` | 9 production Rust crates and dev-only `allegedly-docgen` | Built and tested |
| `bend/` | Formally verified Bend 2.0 financial invariants (`LAWS.bend`, `PROOF.bend`, compiled `.mjs`) | Kernel-verified (`ALL PROOFS CHECK`) |
| `packages/ipc-client` | Aligned `ALG2` `v1` binary decoders, Vest/Coinbase/Kraken loaders & stitched history | Built and tested |
| `packages/ui-chrome` | `@ui-sdk/react` primitives, MIT `dockview` shell, draggable dialogs, custom appearance, updater UI | Built and tested |
| `apps/desktop` | React 19, LWC v5.3, WebGL2 overlay, Drawing Engine, Tauri v2 desktop host | Active UI development |
| `.github/workflows/release.yml` | Automated macOS (arm64/x64) + Windows (x64) release & Ed25519 updater pipeline | Live (`v0.1.0+`) |
| `schemas/ipc-v1/ipc-contract.json` | Generated Rust-to-TypeScript wire schema and golden fixture bytes | Verified (`0` mismatches) |
| [`Plan-of-Record.md`](./Plan-of-Record.md) | Consolidated executive Plan of Record and Stage D kickoff guide | Complete (`Phase 5`) |
| [`00-Start-Here.md`](./00-Start-Here.md) | Obsidian vault entry page and phase index | Active |
| [`docs/UI-SYSTEM.md`](./docs/UI-SYSTEM.md) | UI tokens, `@ui-sdk/react` reset rules, and visual QA checklist | Active |
| `docs/01-Charter/` to `docs/06-Risk/` | Charter, Research `R01`-`R10`, `QuantPad-Audit`, Spikes `S01`-`S08`, ADRs `0001`-`0011`, Roadmap & `QuantPad-Adoption-Plan` | Active |
| `docs/07-Reviews/` and `docs/08-Dashboards/` | Red-Team audit reports and `Unverified-Claims` tracking register | Active |
| `docs/99-Meta/` | Agent roster, handoffs, prompt log, and worklog | Active |

## Architecture summary

- **Desktop shell and UI:** Tauri v2 (`custom-protocol`, `tauri-plugin-updater`), React 19, TypeScript, Tailwind CSS v4, `@ui-sdk/react` (`0.1.0-beta.17`), and MIT `dockview` (`8.9.1`).
- **Charting and order flow:** TradingView `lightweight-charts` (`v5.3.0`) with a synchronous WebGL2 `ISeriesPrimitive` overlay, clean-room Drawing Engine (`.atanalysis.toml`), and Canvas2D `60 Hz` DOM Ladder and Time and Sales.
- **Rust & Bend core:** Zero-float fixed-point types (`PriceE9`, `QtyE9`, `MoneyMicros`, `TimestampNs`), per-provider `rtrb` SPSC queues, single-threaded Dispatcher, `FootprintSlabArena`, 16-ary Dyadic VRVP, 5-tier `ProvenanceTier`, and Bend 2.0 Lean-kernel-checked invariants.
- **Storage and replay:** SQLite WAL (`PRAGMA fullfsync = ON` batched commit measured at `3.961 ms` on Apple M2 APFS), `.atvault` Zstd-3 + `CRC32` archives, and Apache Parquet / Arrow compaction with cross-speed `SHA-256` replay parity.
- **Studies and execution safety:** Native Rust built-ins plus sandboxed Luau (`mlua`, `<= 64 MiB` global pool) and Paper/Sim OMS only in `v0.1` (`live_armed = false`, `updates.checkOnStartup = false`, `0` outbound sockets on boot, `9/9` forbidden prop/gateway checks enforced).

## Further reading

- Open Obsidian at [`00-Start-Here.md`](./00-Start-Here.md).
- Read [`AGENTS.md`](./AGENTS.md) for UI kit policy (`@ui-sdk/react` and `@ui-sdk/core` `"0.1.0-beta.17"`, `Apache-2.0`) and safety rails.
