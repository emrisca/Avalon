---
title: "QuantPad Adoption & Implementation Plan (WP-1 – WP-7)"
type: roadmap
status: active
phase: Post-v0.1.12 / v0.2–v0.5 Execution
owner: orchestrator
updated: 2026-12-03
code_refs:
  - docs/02-Research/QuantPad-Audit.md
  - docs/04-Architecture/ADRs/0011-pine-runner-sidecar-and-local-mcp.md
  - docs/05-Roadmap/Milestones.md
  - docs/06-Risk/License-Registry.md
---

# QuantPad Adoption & Implementation Plan (`WP-1` – `WP-7`)

> **Origin:** Approved by Abel on `2026-12-03` following [[QuantPad-Audit]].
> **Architectural Decision:** Governed by [[0011-pine-runner-sidecar-and-local-mcp|ADR-0011]] (strict `AGPL-3.0-only` child-process isolation for Pine Script execution, unified study visual artifact contract, local `allegedly-mcp` server, `$0` FRED/SEC EDGAR feeds, Databento continuous futures symbology, and local Parquet on-demand resampling).
> **Baseline:** `main` at `v0.1.12` (`ea85f84`) — Order Book Heatmap, Large Trade Bubbles, 6-column DOM Pulling & Stacking, Footprint Pro (Stacked Imbalances, Unfinished Auctions, Intra-Bar Max/Min Delta + CVD), Dedicated Time & Sales Tape, async non-blocking Vest REST/WS + backfills, and formally verified Bend 2.0 order-flow invariants are **already shipped**.

---

## 1. Execution Sequence & Dependency Graph

```mermaid
flowchart LR
    WP1["WP-1: SuperDOM Grouping, Order Count & Book Table"] --> WP4["WP-4: Replay & Backtest Session/Orderflow Post-Mortems"]
    WP2["WP-2: Unified Study Visual Artifact Contract"] --> WP3["WP-3: Process-Isolated Pine Runner Sidecar"]
    WP2 --> WP5["WP-5: Local allegedly-mcp Server"]
    WP4 --> WP5
    WP6["WP-6: Free FRED/EDGAR Feeds & Continuous Futures (.v.0/.c.0/.n.0)"] --> WP7["WP-7: Local Parquet On-Demand Timeframe Resampling"]
    WP7 --> WP5
```

| Work Package | Target Milestone | Primary Crates / Packages | Complexity | Dependencies |
|---|---|---|---|---|
| **WP-1** — SuperDOM Tick Grouping (`1/2/5/10`), `order_count` & Book Table | `v0.1.13` (Immediate) | `apps/desktop` (`dom-pulling-stacking.ts`, `dom-ladder-panel.tsx`) | Low | None (ready now) |
| **WP-2** — Unified Study Visual Artifact Contract | `v0.2` (Core) | `crates/allegedly-studies`, `packages/ipc-client`, `apps/desktop` (`chart-panel.tsx`) | Medium | None |
| **WP-3** — Process-Isolated Pine Script Runner Sidecar (`AGPL-3.0-only` boundary) | `v0.2` / `v0.5` | `sidecars/pine-runner/` (isolated repo/pkg), `apps/desktop/src-tauri`, `apps/desktop` | High | WP-2 |
| **WP-4** — Replay & Backtest Regime / Session / Pre-Entry Orderflow Post-Mortems | `v0.2` | `crates/allegedly-replay`, `apps/desktop` (`backtest-engine.ts`, analytics drawer) | Medium | None |
| **WP-5** — Local `allegedly-mcp` Server (stdio + localhost HTTP) | `v0.2` | `crates/allegedly-mcp` (new binary crate), `crates/allegedly-ipc` | Medium-High | WP-2, WP-4 |
| **WP-6** — Free Macro/Fundamental Feeds (FRED + SEC EDGAR) & Databento Continuous Futures | `v0.2` | `crates/allegedly-ingest`, `packages/ipc-client`, `apps/desktop` | Medium | None |
| **WP-7** — Local Parquet/Arrow On-Demand Timeframe Resampling | `v0.2` | `crates/allegedly-storage`, `crates/allegedly-ipc`, `apps/desktop` | Medium | None (pairs cleanly with WP-6) |

---

## 2. Detailed Work Packages

---

### WP-1: SuperDOM Tick Grouping (`1 / 2 / 5 / 10`), `order_count` Display & "Open Book as Table"

- **Goal:** Match and surpass QuantPad's L2 Order Book header ergonomics while preserving Allegedly's zero-React-reconciliation `60 fps` Canvas2D hot path (`SV-14`).
- **Concrete Changes:**
  1. **Tick Grouping Selector (`1× / 2× / 5× / 10× / 25×`):**
     - Add `tickGroupMultiplier` state (`1 | 2 | 5 | 10 | 25`) to `dom-ladder-panel.tsx` header (persisted per symbol in local workspace state).
     - Update `aggregateDomLevelsByTickGroup()` in `apps/desktop/src/lib/dom-pulling-stacking.ts` to roll up resting bid/ask sizes, Pulling & Stacking deltas, session volume-at-price, and `order_count` into integer tick buckets (`groupStep = tickSize * multiplier`) with zero float drift.
  2. **Per-Level `order_count` Rendering:**
     - Surface `LiveL2BookLevel.order_count` (already present in `packages/ipc-client` binary wire types) as a subtle secondary badge `(N)` inside Bid/Ask cells when `order_count > 0` (e.g., Databento MBO/MBP feeds), while honestly omitting it on L2 venues that do not report order counts (`SV-11`).
  3. **"Open Book as Table" Snapshot Export / Modal:**
     - Add an icon button in the DOM header that opens a clean, filterable `@tanstack/table` snapshot of the current aggregated book (`Price | Bid Orders | Bid Size | P/S | Ask Size | Ask Orders | Session Vol | Cum Bid | Cum Ask`) with 1-click **Copy CSV** / **Copy JSON**.
- **Target Files:**
  - `apps/desktop/src/lib/dom-pulling-stacking.ts`
  - `apps/desktop/src/lib/dom-pulling-stacking.test.ts`
  - `apps/desktop/src/components/dom-ladder-panel.tsx`
- **Acceptance Criteria:**
  - Switching `1× → 2× → 5× → 10×` re-buckets live Vest/Coinbase/Kraken/Sim DOM in `< 1 ms` with conserved total resting volume and conserved P/S sums.
  - Canvas2D DOM remains `>= 60 fps` (`0.00 ms` React layout thrash).
  - Unit tests verify exact volume/order-count conservation across all multipliers and odd tick sizes (`0.01`, `0.25`, `0.5`).

---

### WP-2: Unified Study Visual Artifact Contract

- **Goal:** Establish a single, runtime-agnostic visual output schema (`StudyVisualArtifact`) shared by **Tier-1 Native Rust**, **Tier-2 Wasmtime**, **Tier-3 Luau**, and the **WP-3 Pine Runner Sidecar**, so every study renders identically on the chart and auto-generates clean TradingView-style Settings UI.
- **Concrete Changes:**
  1. **Canonical Rust & TypeScript Schema (`StudyVisualArtifact`):**
     - `meta`: `{ id, title, shortTitle, overlay: boolean, precision?, runtime: 'native' | 'wasm' | 'luau' | 'pine-sidecar' }`
     - `inputs`: typed input descriptors (`int`, `float`, `bool`, `string`, `source`, `color`, `session`, `timeframe`, `group`, `tooltip`, `min`, `max`, `step`, `options`) — drives auto-generated **Inputs / Style / Visibility** tabs in `IndicatorSettingsDialog`.
     - `plots`: `line | histogram | columns | area | stepline | circles | cross` with per-bar color arrays and optional `plotshape` / `plotchar` markers.
     - `fillBands`: `{ id, plotA, plotB, color, opacity }` shaded zones between two plots or hlines.
     - `hlines`: `{ price, title, color, style, width }`.
     - `barColors`: per-bar candle tint overrides (with `null` / `na` sentinel meaning "preserve default").
     - `drawings`: programmatic `lines`, `boxes`, `labels`, `polylines` anchored in `(barTime, price)`.
     - `tables`: pinned corner summary tables (`top_right`, `bottom_right`, etc.) rendered in a lightweight overlay layer without blocking chart mouse events.
     - `strategyState` *(optional)*: `{ equityCurve, closedTrades, openPosition, metrics }` for strategy scripts.
  2. **NaN / `na` Sentinel Codec:**
     - Standardize explicit `null` / `__ALLEGEDLY_NA__` encoding across JSON and `i64::MIN` across binary IPC so `NaN` / `±Infinity` never corrupt JSON serialization or WebGL2 buffers.
  3. **Chart Renderer Integration:**
     - Add `renderStudyVisualArtifact()` adapter in `apps/desktop/src/components/chart-panel.tsx` and `apps/desktop/src/lib/webgl2-orderflow-overlay.ts` so `fillBands`, `hlines`, `barColors`, `drawings`, and `tables` render at `0.000 CSS px` sync with LWC v5.3.
- **Target Files:**
  - `crates/allegedly-studies/src/artifact.rs` (new)
  - `packages/ipc-client/src/study-artifact.ts` (new)
  - `apps/desktop/src/components/chart-panel.tsx`
  - `apps/desktop/src/components/indicator-settings-dialog.tsx`
- **Acceptance Criteria:**
  - Existing Luau studies (`allegedly-studies`) and built-in indicators emit valid `StudyVisualArtifact` payloads without regressions.
  - Auto-generated Settings modal renders Inputs/Style/Visibility cleanly using shared `packages/ui-chrome/src/primitives.tsx` (`UiSwitch`, `UiInput`, `UiSelect`).
  - JSON round-trip test confirms `NaN`, `+Infinity`, `-Infinity`, and Pine `na` survive serialization deterministically.

---

### WP-3: Process-Isolated Pine Script Runner Sidecar (`AGPL-3.0-only` Boundary)

- **Goal:** Let traders paste and run existing **Pine Script v5/v6** indicators and strategies directly inside Allegedly with instant auto-generated Settings UI — while preserving **100% `Apache-2.0` license purity** for Allegedly core (`ADR-0001`, `ADR-0011`, `License-Registry.md`).
- **License & Isolation Architecture (Non-Negotiable):**
  - `@quantpad/pine-runner` / `pinets@0.9.27` is **`AGPL-3.0-only`**.
  - It MUST NEVER be added to Allegedly's root `package.json`, `Cargo.toml`, or bundled into Allegedly's JS/Rust runtime.
  - It runs exclusively as an **opt-in, arm's-length child process** (`allegedly-pine-sidecar`, installed/downloaded separately or built from a separate `AGPL-3.0-only` sidecar repo with full Corresponding Source published).
  - Communication is strictly over stdin/stdout or temp-file **JSON protocol** (`scan` and `run` commands) with hard wall-clock timeout (`5,000 ms` default), memory ceiling (`--max-old-space-size=256`), and zero filesystem/network access outside the single request/bars temp file.
- **Concrete Changes:**
  1. **Rust Sidecar Supervisor (`apps/desktop/src-tauri/src/pine_sidecar.rs`):**
     - `pine_sidecar_status`: checks if the user has configured/installed the external Pine sidecar binary/script (`node` + `pine-runner` path).
     - `pine_sidecar_scan(source: String)`: invokes `scan` mode asynchronously (`spawn_blocking` + kill-on-timeout), returning parsed `input.*` descriptors and `indicator()`/`strategy()` metadata.
     - `pine_sidecar_run(source, inputs, bars_path)`: writes active chart OHLCV bars to a temp JSON/NDJSON file, invokes `run` mode, decodes NaN/Infinity sentinels, and maps output to `StudyVisualArtifact` (`WP-2`).
  2. **Pine Script Editor & Library UX (`apps/desktop`):**
     - Add a clean **Pine Script** tab inside the Script Editor / Indicators dialog with:
       - Paste/Save `.pine` scripts locally in `<ALLEGEDLY_HOME>/scripts/pine/`.
       - Automatic `scan` on save → immediately populates the **Inputs / Style / Visibility** modal.
       - Honest sidecar badge (`Pine Sidecar · Isolated Process`) and one-click setup instructions if the optional sidecar is not installed.
  3. **CI License Guardrail:**
     - Extend `scripts/ci/check-npm-policy.mjs` and `deny.toml` to verify `pinets` and `@quantpad/pine-runner` NEVER appear in Allegedly's core lockfiles (`pnpm-lock.yaml`, `Cargo.lock`).
- **Target Files:**
  - `apps/desktop/src-tauri/src/pine_sidecar.rs` (new)
  - `apps/desktop/src-tauri/src/main.rs` (register async Tauri commands)
  - `apps/desktop/src/lib/pine-sidecar-client.ts` (new)
  - `apps/desktop/src/components/indicators-dialog.tsx`
  - `scripts/ci/check-npm-policy.mjs`
- **Acceptance Criteria:**
  - A real Pine Script indicator (e.g., VWAP Key Levels / Trading Sessions) scans its `input.*` parameters, generates Settings controls, runs on `5,000` bars in `< 500 ms`, and renders plots + fillBands + hlines on the chart.
  - A hostile infinite-loop Pine script is forcibly terminated by the Rust supervisor within timeout with zero UI freeze.
  - `pnpm-lock.yaml` and `Cargo.lock` contain **zero** `AGPL-3.0` packages (`check-npm-policy.mjs` + `cargo-deny` pass).

---

### WP-4: Replay & Backtest Regime / Session / Pre-Entry Orderflow Post-Mortems

- **Goal:** Upgrade Allegedly's deterministic replay and paper/strategy backtesting with institutional post-mortem analytics inspired by QuantPad's Quant-Agent workflow — powered by Allegedly's real tick/footprint engine.
- **Concrete Changes:**
  1. **Session & Regime Tagging (`crates/allegedly-replay` + `apps/desktop/src/lib/backtest-analytics.ts`):**
     - Tag every closed replay/paper/strategy trade with:
       - **Trading Session:** `Tokyo`, `London`, `NY Open`, `NY PM`, `Overnight` (configurable timezone/hours, reusing Allegedly's Trading Sessions math).
       - **Volatility Regime:** ATR percentile bucket (`Low < 33%`, `Normal 33–66%`, `High > 66%`) at entry.
       - **Trend / VWAP Context:** Distance from session VWAP in `σ` (`above +1σ`, `inside VA`, `below -1σ`).
  2. **Pre-Entry Orderflow Capture:**
     - For every executed trade during replay or live paper trading, snapshot the **N bars (default 5) prior to entry**: cumulative delta, footprint imbalance count (buy vs. sell stacked imbalances), unfinished auction proximity, and volume ratio vs. 20-bar mean.
  3. **Post-Mortem Analytics Drawer & Export:**
     - Add a clean **Performance & Regime Breakdown** tab to the Replay/Backtest panel showing:
       - Net P&L, Win Rate, Profit Factor, Max Drawdown, Expectancy, Sharpe/Sortino.
       - **By-Session P&L table** (`Tokyo | London | NY Open | NY PM | Overnight`).
       - **By-Orderflow Alignment table** (`With Delta / Stacked Imbalance` vs. `Against Delta`).
       - 1-click **Export Post-Mortem JSON** (also directly queryable by `WP-5` `allegedly-mcp`).
- **Target Files:**
  - `crates/allegedly-replay/src/analytics.rs` (new)
  - `apps/desktop/src/lib/backtest-analytics.ts` (new)
  - `apps/desktop/src/lib/backtest-analytics.test.ts` (new)
  - `apps/desktop/src/components/replay-bar.tsx` / analytics panel
- **Acceptance Criteria:**
  - 100% deterministic `i64` / fixed-point P&L and drawdown math (`SV-08` compliant in Rust core).
  - Post-mortem JSON cleanly surfaces winning vs. losing session regimes and pre-entry delta alignment across `100+` replay trades.

---

### WP-5: Local `allegedly-mcp` Server (Bring-Your-Own-AI, `$0` Cost)

- **Goal:** Give every trader QuantPad's "AI Quant-Agent" experience locally for **$0** (no per-token SaaS fees, no cloud telemetry, `SV-01` preserved) by exposing Allegedly's live chart, historical vault, order-flow engine, and backtest post-mortems over a standard local **Model Context Protocol (MCP)** server (`stdio` + opt-in `127.0.0.1` HTTP).
- **Safety & Privacy Invariants:**
  - **Disabled by default** (`mcp.enabled = false` in `workspace.toml`, `SV-01` zero open sockets at boot).
  - **Strictly read-only for execution:** NEVER exposes live order placement, cancel, or broker credentials (`ADR-0009`). Only chart inspection, market data, order-flow queries, backtest analysis, and study preview/injection.
  - **Localhost-only (`127.0.0.1`)** or **`stdio`** transport — never binds `0.0.0.0`.
- **Exposed MCP Tools (`v1`):**
  1. `allegedly_get_chart_state` — active symbol, provider, timeframe, visible time/price range, active indicators, active drawings.
  2. `allegedly_search_symbols` — search across Vest, Coinbase, Kraken, Databento, and local `.atvault` symbols.
  3. `allegedly_get_bars` — fetch OHLCV bars (from live cache or local `.atvault` Parquet with `WP-7` on-demand resampling).
  4. `allegedly_get_orderflow_summary` — query footprint deltas, stacked imbalances, unfinished auctions, VRVP POC/VAH/VAL, and large trade bubbles over a bar range.
  5. `allegedly_get_backtest_postmortem` — retrieve `WP-4` trade list, equity curve, session/regime breakdown, and pre-entry orderflow stats.
  6. `allegedly_run_study` — validate & run a Luau or Pine-sidecar script against a symbol/timeframe and optionally push its `StudyVisualArtifact` onto the active chart (user-confirmed).
- **Target Files:**
  - `crates/allegedly-mcp/` (new binary + lib crate in workspace `Cargo.toml`)
  - `crates/allegedly-ipc/src/mcp_bridge.rs` (local IPC socket/pipe to running desktop app)
  - `apps/desktop/src/components/settings-dialog.tsx` (opt-in **Settings → AI / Local MCP** toggle + copy-paste config snippet for Claude Desktop / Cursor / OpenMausBot)
- **Acceptance Criteria:**
  - `SV-01` verified: `0` listening sockets when `mcp.enabled = false`.
  - When enabled, Claude Desktop / Cursor / OpenMausBot connects over `stdio` or `127.0.0.1`, queries live chart bars + footprint imbalances + backtest post-mortems, and returns structured JSON in `< 50 ms`.
  - Automated security test confirms zero OMS/execution mutation tools exist in the MCP tool manifest.

---

### WP-6: Free Macro & Fundamental Feeds (FRED + SEC EDGAR) & Databento Continuous Futures Symbology

- **Goal:** Broaden Allegedly's `$0` local-first data catalog beyond crypto/perps to match QuantPad's macro, fundamental, and continuous futures coverage — with full 5-tier provenance honesty (`ADR-0008`).
- **Concrete Changes:**
  1. **FRED Macro Data Adapter (`$0` Public API / CSV):**
     - Support symbol prefix `FRED:` (e.g., `FRED:FEDFUNDS`, `FRED:CPIAUCSL`, `FRED:DGS10`, `FRED:T10Y2Y`, `FRED:UNRATE`, `FRED:M2SL`).
     - Fetches public FRED CSV series (no API key required for direct CSV endpoint, optional BYOK FRED API key in OS Keychain for search/metadata), caches locally in `<ALLEGEDLY_HOME>/vault/macro/`, and plots as a standalone chart or lower-pane macro overlay.
  2. **SEC EDGAR Filing & Earnings Markers (`$0` Public SEC API):**
     - For equity tickers (e.g., `AAPL`, `NVDA`, `TSLA` on Vest Equities / Alpaca / Databento), fetch public SEC EDGAR `submissions/CIK*.json` (with compliant `User-Agent` header) to plot `10-K`, `10-Q`, and `8-K` filing markers directly on the chart timeline with clickable summary popovers.
  3. **Databento Continuous Futures Symbology (`.v.0`, `.c.0`, `.n.0`, `.FUT`):**
     - Extend `crates/allegedly-ingest` Databento `.dbn.zst` importer (`ST-12`) and symbol resolver to recognize:
       - `ES.v.0` (front-month volume roll), `ES.c.0` (calendar roll), `ES.n.0` (open-interest roll), and `ES.FUT` (all expiries).
     - Support **Unadjusted**, **Back-Adjusted (Panama additive)**, and **Ratio-Adjusted** roll stitching modes with visible on-chart roll-date markers (`Roll: ESH6 → ESM6`).
- **Target Files:**
  - `crates/allegedly-ingest/src/fred.rs` (new)
  - `crates/allegedly-ingest/src/edgar.rs` (new)
  - `crates/allegedly-ingest/src/continuous_futures.rs` (new)
  - `packages/ipc-client/src/macro-feeds.ts` (new)
  - `apps/desktop/src/components/symbol-search-dialog.tsx`
- **Acceptance Criteria:**
  - `FRED:DGS10` and `FRED:CPIAUCSL` load and render cleanly offline after first local cache write (`ProvenanceTier` clearly labeled `Macro / Public Official`).
  - `10-Q` / `10-K` markers appear on equity charts at exact filing timestamps.
  - Continuous futures stitch unit tests prove zero NaN gaps and exact additive/ratio offset conservation across contract roll boundaries (paired with a Bend 2.0 roll-conservation law).

---

### WP-7: Local Parquet / Arrow On-Demand Timeframe Resampling

- **Goal:** Make switching timeframes (`1m → 3m → 5m → 15m → 30m → 1h → 4h → 1D`) instantaneous (`< 15 ms`) and 100% offline-capable once base bars or ticks are cached in `.atvault` Parquet.
- **Concrete Changes:**
  1. **Rust On-Demand Resampler (`crates/allegedly-storage/src/resample.rs`):**
     - Reads locally stored `1m` (or tick) Apache Parquet / Arrow IPC files in `<ALLEGEDLY_HOME>/vault/` and aggregates into any arbitrary target interval (`2m`, `3m`, `5m`, `15m`, `45m`, `2h`, `4h`, `1D`, `1W`) using zero-float `i64` OHLCV rules (`first(open)`, `max(high)`, `min(low)`, `last(close)`, `sum(volume)`), respecting session alignment.
     - Automatically verified against the formally proved `bend/allegedly_core.bend` candle aggregation & volume-conservation laws.
  2. **Frontend Fallback & Cache-First Loader:**
     - When switching timeframes in `apps/desktop`, check local `.atvault` resampler first for instant render, then reconcile only the trailing live delta from the active WS/REST feed.
- **Target Files:**
  - `crates/allegedly-storage/src/resample.rs` (new)
  - `crates/allegedly-ipc/src/commands.rs`
  - `packages/ipc-client/src/candle-history-cache.ts`
- **Acceptance Criteria:**
  - Resampling `100,000` `1m` bars into `15m` / `1h` / `4h` completes in `< 15 ms` on Apple M2 with exact volume conservation (`sum(1m.vol) == sum(resampled.vol)`).
  - Offline timeframe switching works with zero network requests (`SV-01`).

---

## 3. Governance & Verification Checklist

Every work package (`WP-1`–`WP-7`) must pass before merge:
- [ ] `bash scripts/ci/check-no-floats.sh` & `bash scripts/ci/check-no-legacy-prefix.sh`
- [ ] `node scripts/ci/check-npm-policy.mjs` (zero `AGPL-3.0`, `GPL-3.0`, or `dockview-enterprise` in core lockfiles)
- [ ] `pnpm bend:verdict && pnpm bend:build` (formal invariants green)
- [ ] `cargo test --workspace --release` + `pnpm typecheck && pnpm test`
- [ ] Visual screenshot inspection of every UI addition (`docs/UI-SYSTEM.md`) — dark + light mode, clean TradingView-style chrome with zero clutter.
