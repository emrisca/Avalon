---
title: "QuantPad Adoption & Implementation Plan (WP-1 – WP-10)"
type: roadmap
status: active
phase: Post-v0.1.12 / v0.2–v0.5 Execution
owner: orchestrator
updated: 2026-12-04
code_refs:
  - docs/02-Research/QuantPad-Audit.md
  - docs/04-Architecture/ADRs/0011-pine-runner-sidecar-and-local-mcp.md
  - docs/05-Roadmap/Milestones.md
  - docs/06-Risk/License-Registry.md
---

# QuantPad Adoption & Implementation Plan (`WP-1` – `WP-10`)

> **Origin:** Approved by Abel on `2026-12-03` following [[QuantPad-Audit]].
> **Architectural Decision:** Governed by [[0011-pine-runner-sidecar-and-local-mcp|ADR-0011]] (strict `AGPL-3.0-only` child-process isolation for Pine Script execution, unified study visual artifact contract, local `avalon-mcp` server, `$0` FRED/SEC EDGAR feeds, Databento continuous futures symbology, and local Parquet on-demand resampling).
> **December 4 extension.** WP-8 through WP-10 cover replay execution, local optimization and optional AI strategy research. WP-3 includes a PineWASM evaluation. Milestones for these additions are proposed. See [[0007-backtest-engine-adopt-vs-build|ADR-0007]] and [[R07-Storage-Replay-Backtest|R07]].
> **Baseline:** `main` at `v0.1.12` (`ea85f84`) — Order Book Heatmap, Large Trade Bubbles, 6-column DOM Pulling & Stacking, Footprint Pro (Stacked Imbalances, Unfinished Auctions, Intra-Bar Max/Min Delta + CVD), Dedicated Time & Sales Tape, async non-blocking Vest REST/WS + backfills, and formally verified Bend 2.0 order-flow invariants are **already shipped**.

---

## 1. Execution Sequence & Dependency Graph

```mermaid
flowchart LR
    WP1["WP-1: SuperDOM Grouping, Order Count & Book Table"] --> WP4["WP-4: Replay & Backtest Session/Orderflow Post-Mortems"]
    WP2["WP-2: Unified Study Visual Artifact Contract"] --> WP3["WP-3: Process-Isolated Pine Runner Sidecar"]
    WP2 --> WP5["WP-5: Local avalon-mcp Server"]
    WP4 --> WP5
    WP6["WP-6: Free FRED/EDGAR Feeds & Continuous Futures (.v.0/.c.0/.n.0)"] --> WP7["WP-7: Local Parquet On-Demand Timeframe Resampling"]
    WP7 --> WP5
    WP8["WP-8: Deterministic Rust backtests"] --> WP9["WP-9: Local parameter sweeps"]
    WP9 --> WP10["WP-10: AI strategy experiments"]
```

| Work Package | Target Milestone | Primary Crates / Packages | Complexity | Dependencies |
|---|---|---|---|---|
| **WP-1** — SuperDOM Tick Grouping (`1/2/5/10`), `order_count` & Book Table | `v0.1.13` (Immediate) | `apps/desktop` (`dom-pulling-stacking.ts`, `dom-ladder-panel.tsx`) | Low | None (ready now) |
| **WP-2** — Unified Study Visual Artifact Contract | `v0.2` (Core) | `crates/avalon-studies`, `packages/ipc-client`, `apps/desktop` (`chart-panel.tsx`) | Medium | None |
| **WP-3** — Process-Isolated Pine Script Runner Sidecar (`AGPL-3.0-only` boundary) | `v0.2` / `v0.5` | `sidecars/pine-runner/` (isolated repo/pkg), `apps/desktop/src-tauri`, `apps/desktop` | High | WP-2 |
| **WP-4** — Replay & Backtest Regime / Session / Pre-Entry Orderflow Post-Mortems | `v0.2` | `crates/avalon-replay`, `apps/desktop` (`backtest-engine.ts`, analytics drawer) | Medium | None |
| **WP-5** — Local `avalon-mcp` Server (stdio + localhost HTTP) | `v0.2` | `crates/avalon-mcp` (new binary crate), `crates/avalon-ipc` | Medium-High | WP-2, WP-4 |
| **WP-6** — Free Macro/Fundamental Feeds (FRED + SEC EDGAR) & Databento Continuous Futures | `v0.2` | `crates/avalon-ingest`, `packages/ipc-client`, `apps/desktop` | Medium | None |
| **WP-7** — Local Parquet/Arrow On-Demand Timeframe Resampling | `v0.2` | `crates/avalon-storage`, `crates/avalon-ipc`, `apps/desktop` | Medium | None (pairs cleanly with WP-6) |
| **WP-8** — Deterministic backtests | Proposed v0.2 foundation | `avalon-replay`, `avalon-oms`, desktop replay panel | High | ADR-0007 |
| **WP-9** — Local parameter sweeps and walk-forward validation | After WP-8 | `avalon-replay`, desktop backtest panel | High | WP-8 |
| **WP-10** — Optional AI strategy experiments | After WP-9 | Local experiment runner and backtest panel | Medium–high | WP-9 |

---

## 2. Detailed Work Packages

---

### WP-1: SuperDOM Tick Grouping (`1 / 2 / 5 / 10`), `order_count` Display & "Open Book as Table"

- **Goal:** Match and surpass QuantPad's L2 Order Book header ergonomics while preserving Avalon's zero-React-reconciliation `60 fps` Canvas2D hot path (`SV-14`).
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

**Implementation checkpoint (December 4).** The SuperDOM remembers the grouping per symbol and groups resting size, pulling and stacking, and session volume in fixed-point price buckets. The first setting preserves feed prices. Grouped labels show the lower edge of each bucket. The spread still uses the raw best bid and ask. Counts appear when supplied for all resting levels in that bucket; unknown counts are shown as a dash in the table. **Open book as table** captures a point-in-time snapshot with cumulative sizes by side. Copy CSV and Copy JSON export the rows matching the current filter. The browser fixture measured 0.20 ms p95 across 1,000 grouping passes with 24 resting and 576 tracked prices per side. The canvas and dialog were inspected in both themes with an offline simulator. Live-provider frame rate remains unmeasured.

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
     - Standardize explicit `null` / `__AVALON_NA__` encoding across JSON and `i64::MIN` across binary IPC so `NaN` / `±Infinity` never corrupt JSON serialization or WebGL2 buffers.
  3. **Chart Renderer Integration:**
     - Add `renderStudyVisualArtifact()` adapter in `apps/desktop/src/components/chart-panel.tsx` and `apps/desktop/src/lib/webgl2-orderflow-overlay.ts` so `fillBands`, `hlines`, `barColors`, `drawings`, and `tables` render at `0.000 CSS px` sync with LWC v5.3.
- **Target Files:**
  - `crates/avalon-studies/src/artifact.rs` (new)
  - `packages/ipc-client/src/study-artifact.ts` (new)
  - `apps/desktop/src/components/chart-panel.tsx`
  - `apps/desktop/src/components/indicator-settings-dialog.tsx`
- **Acceptance Criteria:**
  - Existing Luau studies (`avalon-studies`) and built-in indicators emit valid `StudyVisualArtifact` payloads without regressions.
  - Auto-generated Settings modal renders Inputs/Style/Visibility cleanly using shared `packages/ui-chrome/src/primitives.tsx` (`UiSwitch`, `UiInput`, `UiSelect`).
  - JSON round-trip test confirms `NaN`, `+Infinity`, `-Infinity`, and Pine `na` survive serialization deterministically.

---

**Implementation checkpoint (December 4).** Built-ins and Luau emit version 1 artifacts through the existing study command. The response also includes its original single-series fields. Existing Luau scripts can return a numeric series. A rich script returns a table with `version = 1`, `meta`, and its plots and annotations. It can read saved descriptor values from `inputs`, with defaults supplied by the script. Chart settings generate input controls from descriptors and per-plot appearance controls for multi-plot studies. Chart annotations use Lightweight Charts pane coordinates and run without React rendering on chart frames. JSON uses null for a gap and explicit sentinels for NaN and signed infinities. LWC receives whitespace points for all non-finite samples. `i64::MIN` is reserved for gaps in future binary study samples. Wasmtime and Pine emitters can use this schema when those runtimes are integrated.

### WP-3: Process-Isolated Pine Script Runner Sidecar (`AGPL-3.0-only` Boundary)

- **Goal:** Let traders paste and run existing **Pine Script v5/v6** indicators and strategies directly inside Avalon with instant auto-generated Settings UI — while preserving **100% `Apache-2.0` license purity** for Avalon core (`ADR-0001`, `ADR-0011`, `License-Registry.md`).
- **License & Isolation Architecture (Non-Negotiable):**
  - `@quantpad/pine-runner` / `pinets@0.9.27` is **`AGPL-3.0-only`**.
  - It MUST NEVER be added to Avalon's root `package.json`, `Cargo.toml`, or bundled into Avalon's JS/Rust runtime.
  - It runs exclusively as an **opt-in, arm's-length child process** (`avalon-pine-sidecar`, installed/downloaded separately or built from a separate `AGPL-3.0-only` sidecar repo with full Corresponding Source published).
  - Communication is strictly over stdin/stdout or temp-file **JSON protocol** (`scan` and `run` commands) with hard wall-clock timeout (`5,000 ms` default), memory ceiling (`--max-old-space-size=256`), and zero filesystem/network access outside the single request/bars temp file.
- **Concrete Changes:**
  1. **Rust Sidecar Supervisor (`apps/desktop/src-tauri/src/pine_sidecar.rs`):**
     - `pine_sidecar_status`: checks if the user has configured/installed the external Pine sidecar binary/script (`node` + `pine-runner` path).
     - `pine_sidecar_scan(source: String)`: invokes `scan` mode asynchronously (`spawn_blocking` + kill-on-timeout), returning parsed `input.*` descriptors and `indicator()`/`strategy()` metadata.
     - `pine_sidecar_run(source, inputs, bars_path)`: writes active chart OHLCV bars to a temp JSON/NDJSON file, invokes `run` mode, decodes NaN/Infinity sentinels, and maps output to `StudyVisualArtifact` (`WP-2`).
  2. **Pine Script Editor & Library UX (`apps/desktop`):**
     - Add a clean **Pine Script** tab inside the Script Editor / Indicators dialog with:
       - Paste/Save `.pine` scripts locally in `<AVALON_HOME>/scripts/pine/`.
       - Automatic `scan` on save → immediately populates the **Inputs / Style / Visibility** modal.
       - Honest sidecar badge (`Pine Sidecar · Isolated Process`) and one-click setup instructions if the optional sidecar is not installed.
  3. **CI License Guardrail:**
     - Extend `scripts/ci/check-npm-policy.mjs` and `deny.toml` to verify `pinets` and `@quantpad/pine-runner` NEVER appear in Avalon's core lockfiles (`pnpm-lock.yaml`, `Cargo.lock`).
- **PineWASM evaluation.** Compare pinned versions of PineWASM and the planned QuantPad runner using identical OHLCV, input ranges and scripts. Include a crossover, a bracket exit where both prices trade within one bar, and a strategy that reads its current position. Record compilation time, repeated-trial throughput, peak memory, diagnostics and cancellation on macOS and Windows. Identify which scripts qualify for standalone Wasm and which require a host. The published benchmark is a comparison point for this experiment. [Video walkthrough](https://www.youtube.com/watch?v=PYdMBZD2wj0&t=600s) · [PineWASM benchmarks](https://github.com/artificial-intelligence-edge/PineWASM/blob/main/docs/benchmarks.md)
- **Adoption decision.** Require reproducible signal timing and verified feedback of Avalon fills for strategies that read positions or equity. If that feedback is unavailable, limit support to independent signals and label any emulator results separately. Document supported scripts, measured benefit and distribution terms for the AGPL compiler, runtime and emitted modules before choosing an optional, separately installed runner. Native Avalon strategies can proceed through WP-8 and WP-9 independently. [Broker emulator](https://github.com/artificial-intelligence-edge/PineWASM/blob/main/docs/runtime.md#strategies-the-broker-emulator) · [Artifact distribution](https://github.com/artificial-intelligence-edge/PineWASM/blob/main/docs/artifact-distribution.md)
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

**Implementation checkpoint (December 4).** On macOS, **Indicators → Pine Script → Runner setup** accepts the Node executable and the separately built runner bundle. Avalon saves scripts locally as `.pine` files, scans inputs on save when configured, and runs on up to 5,000 current chart bars. The child is isolated with macOS and Node restrictions. Requests time out after five seconds, output is capped at 8 MiB, and the Node old-space limit is 256 MiB. One run at a time keeps CPU and memory bounded across requests. The host converts the result to the shared study artifact. Pine results are chart snapshots. Avalon does not use the Pine emulator to place or simulate Avalon OMS orders. Windows execution and the PineWASM comparison are pending. The external QuantPad runner at `c3132b8` scanned the fixture and evaluated its plots, fill, and horizontal line over 5,000 bars in 265 ms on the development Mac. [QuantPad runner source](https://github.com/QuantPad/pine-runner/tree/c3132b8)

### WP-4: Replay & Backtest Regime / Session / Pre-Entry Orderflow Post-Mortems

- **Goal:** Upgrade Avalon's deterministic replay and paper/strategy backtesting with institutional post-mortem analytics inspired by QuantPad's Quant-Agent workflow — powered by Avalon's real tick/footprint engine.
- **Concrete Changes:**
  1. **Session & Regime Tagging (`crates/avalon-replay` + `apps/desktop/src/lib/backtest-analytics.ts`):**
     - Tag every closed replay/paper/strategy trade with:
       - **Trading Session:** `Tokyo`, `London`, `NY Open`, `NY PM`, `Overnight` (configurable timezone/hours, reusing Avalon's Trading Sessions math).
       - **Volatility Regime:** ATR percentile bucket (`Low < 33%`, `Normal 33–66%`, `High > 66%`) at entry.
       - **Trend / VWAP Context:** Distance from session VWAP in `σ` (`above +1σ`, `inside VA`, `below -1σ`).
  2. **Pre-Entry Orderflow Capture:**
     - For every executed trade during replay or live paper trading, snapshot the **N bars (default 5) prior to entry**: cumulative delta, footprint imbalance count (buy vs. sell stacked imbalances), unfinished auction proximity, and volume ratio vs. 20-bar mean.
  3. **Post-Mortem Analytics Drawer & Export:**
     - Add a clean **Performance & Regime Breakdown** tab to the Replay/Backtest panel showing:
       - Net P&L, Win Rate, Profit Factor, Max Drawdown, Expectancy, Sharpe/Sortino.
       - **By-Session P&L table** (`Tokyo | London | NY Open | NY PM | Overnight`).
       - **By-Orderflow Alignment table** (`With Delta / Stacked Imbalance` vs. `Against Delta`).
       - 1-click **Export Post-Mortem JSON** (also directly queryable by `WP-5` `avalon-mcp`).
- **Target Files:**
  - `crates/avalon-replay/src/analytics.rs` (new)
  - `apps/desktop/src/lib/backtest-analytics.ts` (new)
  - `apps/desktop/src/lib/backtest-analytics.test.ts` (new)
  - `apps/desktop/src/components/replay-bar.tsx` / analytics panel
- **Acceptance Criteria:**
  - 100% deterministic `i64` / fixed-point P&L and drawdown math (`SV-08` compliant in Rust core).
  - Post-mortem JSON cleanly surfaces winning vs. losing session regimes and pre-entry delta alignment across `100+` replay trades.

---

**Implementation checkpoint (December 4).** **Backtest → Analysis** groups closed replay trades by session, volatility, bar-based session VWAP, and pre-entry orderflow alignment at entry. It reports net P&L, win rate, profit factor, expectancy, closed-trade drawdown, Sharpe, and Sortino, with full post-mortem JSON export. ATR and VWAP use completed intraday bars ending before entry. In Rust (`crates/avalon-replay/src/analytics.rs`), `pre_entry_orderflow_from_atvault` streams recorded `.atvault` ticks over the prior 5 bars, strictly requiring `ExactTickAggr` provenance without `PARTIAL_VENUE`/`OTC_INDICATIVE` modifiers, and extracts cumulative delta, 3-level stacked diagonal buy/sell imbalances, and unfinished high/low auctions via `FootprintSlabArena`, returning explicit missing-data reasons when uncovered or non-exact. For an intraday desktop replay, open **Backtest → Analysis → Recorded ticks** and enter the matching recording’s absolute path and instrument ID. Avalon scans the archive once across the trade entry windows. The report counts entries with qualifying ticks inside the observed recording span. The archive format cannot distinguish a recording interruption from a pause in trading. The JSON includes the archive name, instrument ID, metrics, and reasons for unavailable windows. Bar-only runs report `No Recorded Ticks`. Live paper tick auto-recording remains pending.

### WP-5: Local `avalon-mcp` Server (Bring-Your-Own-AI, `$0` Cost)

- **Goal:** Give every trader QuantPad's "AI Quant-Agent" experience locally for **$0** (no per-token SaaS fees, no cloud telemetry, `SV-01` preserved) by exposing Avalon's live chart, historical vault, order-flow engine, and backtest post-mortems over a standard local **Model Context Protocol (MCP)** server (`stdio` + opt-in `127.0.0.1` HTTP).
- **Safety & Privacy Invariants:**
  - **Disabled by default** (`mcp.enabled = false` in `workspace.toml`, `SV-01` zero open sockets at boot).
  - **Strictly read-only for execution:** NEVER exposes live order placement, cancel, or broker credentials (`ADR-0009`). Only chart inspection, market data, order-flow queries, backtest analysis, and study preview/injection.
  - **Localhost-only (`127.0.0.1`)** or **`stdio`** transport — never binds `0.0.0.0`.
- **Exposed MCP Tools (`v1`):**
  1. `avalon_get_chart_state` — active symbol, provider, timeframe, visible time/price range, active indicators, active drawings.
  2. `avalon_search_symbols` — search across Vest, Coinbase, Kraken, Databento, and local `.atvault` symbols.
  3. `avalon_get_bars` — fetch OHLCV bars (from live cache or local `.atvault` Parquet with `WP-7` on-demand resampling).
  4. `avalon_get_orderflow_summary` — query footprint deltas, stacked imbalances, unfinished auctions, VRVP POC/VAH/VAL, and large trade bubbles over a bar range.
  5. `avalon_get_backtest_postmortem` — retrieve `WP-4` trade list, equity curve, session/regime breakdown, and pre-entry orderflow stats.
  6. `avalon_run_study` — validate & run a Luau or Pine-sidecar script against a symbol/timeframe and optionally push its `StudyVisualArtifact` onto the active chart (user-confirmed).
- **Target Files:**
  - `crates/avalon-mcp/` (new binary + lib crate in workspace `Cargo.toml`)
  - `crates/avalon-ipc/src/mcp_bridge.rs` (local IPC socket/pipe to running desktop app)
  - `apps/desktop/src/components/settings-dialog.tsx` (opt-in **Settings → AI / Local MCP** toggle + copy-paste config snippet for Claude Desktop / Cursor / OpenMausBot)
- **Acceptance Criteria:**
  - `SV-01` verified: `0` listening sockets when `mcp.enabled = false`.
  - When enabled, Claude Desktop / Cursor / OpenMausBot connects over `stdio` or `127.0.0.1`, queries live chart bars + footprint imbalances + backtest post-mortems, and returns structured JSON in `< 50 ms`.
  - Automated security test confirms zero OMS/execution mutation tools exist in the MCP tool manifest.

**Implementation checkpoint (December 4).** `crates/avalon-mcp` ships the read-only local `avalon-mcp` stdio JSON-RPC 2.0 server with the 6 v1 tools (`avalon_get_chart_state`, `avalon_search_symbols`, `avalon_get_bars`, `avalon_get_orderflow_summary`, `avalon_get_backtest_postmortem`, `avalon_run_study`). `McpConfig::default()` keeps `enabled = false` (`SV-01`), `validate_bind_addr()` rejects any non-loopback address (`0.0.0.0`, LAN IPs), and automated security tests confirm zero OMS/execution mutation tools in the manifest. **Settings → AI / Local MCP** controls the native stdio server’s persisted opt-in and copies a client configuration with the actual Avalon data directory. The client starts the separately installed binary, which checks the opt-in at launch and before each request. With MCP enabled, **Backtest → Analysis → Save for local MCP** replaces the latest saved replay post-mortem. A client reads it using `avalon_get_backtest_postmortem` with `{"latest_analysis":true}`. The live desktop chart bridge and opt-in `127.0.0.1` HTTP transport remain pending.

---

### WP-6: Free Macro & Fundamental Feeds (FRED + SEC EDGAR) & Databento Continuous Futures Symbology

- **Goal:** Broaden Avalon's `$0` local-first data catalog beyond crypto/perps to match QuantPad's macro, fundamental, and continuous futures coverage — with full 5-tier provenance honesty (`ADR-0008`).
- **Concrete Changes:**
  1. **FRED Macro Data Adapter (`$0` Public API / CSV):**
     - Support symbol prefix `FRED:` (e.g., `FRED:FEDFUNDS`, `FRED:CPIAUCSL`, `FRED:DGS10`, `FRED:T10Y2Y`, `FRED:UNRATE`, `FRED:M2SL`).
     - Fetches public FRED CSV series (no API key required for direct CSV endpoint, optional BYOK FRED API key in OS Keychain for search/metadata), caches locally in `<AVALON_HOME>/vault/macro/`, and plots as a standalone chart or lower-pane macro overlay.
  2. **SEC EDGAR Filing & Earnings Markers (`$0` Public SEC API):**
     - For equity tickers (e.g., `AAPL`, `NVDA`, `TSLA` on Vest Equities / Alpaca / Databento), fetch public SEC EDGAR `submissions/CIK*.json` (with compliant `User-Agent` header) to plot `10-K`, `10-Q`, and `8-K` filing markers directly on the chart timeline with clickable summary popovers.
  3. **Databento Continuous Futures Symbology (`.v.0`, `.c.0`, `.n.0`, `.FUT`):**
     - Extend `crates/avalon-ingest` Databento `.dbn.zst` importer (`ST-12`) and symbol resolver to recognize:
       - `ES.v.0` (front-month volume roll), `ES.c.0` (calendar roll), `ES.n.0` (open-interest roll), and `ES.FUT` (all expiries).
     - Support **Unadjusted**, **Back-Adjusted (Panama additive)**, and **Ratio-Adjusted** roll stitching modes with visible on-chart roll-date markers (`Roll: ESH6 → ESM6`).
- **Target Files:**
  - `crates/avalon-ingest/src/fred.rs` (new)
  - `crates/avalon-ingest/src/edgar.rs` (new)
  - `crates/avalon-ingest/src/continuous_futures.rs` (new)
  - `packages/ipc-client/src/macro-feeds.ts` (new)
  - `apps/desktop/src/components/symbol-search-dialog.tsx`
- **Acceptance Criteria:**
  - `FRED:DGS10` and `FRED:CPIAUCSL` load and render cleanly offline after first local cache write (`ProvenanceTier` clearly labeled `Macro / Public Official`).
  - `10-Q` / `10-K` markers appear on equity charts at exact filing timestamps.
  - Continuous futures stitch unit tests prove zero NaN gaps and exact additive/ratio offset conservation across contract roll boundaries (paired with a Bend 2.0 roll-conservation law).

**Implementation checkpoint (December 4).** `crates/avalon-ingest` now includes `fred.rs` (`$0` public FRED CSV parser with fixed-point `i64` `1e9` parsing, atomic offline cache in `macro/FRED_<ID>.csv`, and `Macro / Public Official` provenance), `edgar.rs` (SEC-compliant `User-Agent` `submissions/CIK*.json` parser extracting sorted `10-K`/`10-Q`/`8-K` timestamps), and `continuous_futures.rs` (Databento `.v.0`/`.c.0`/`.n.0`/`.FUT` symbology parser and fixed-point Unadjusted, Panama Back-Adjusted, and Ratio-Adjusted roll stitching with roll markers). `packages/ipc-client/src/macro-feeds.ts` exports the matching TypeScript DTOs and parsers. Chart timeline marker rendering for EDGAR/roll events remains pending.

---

### WP-7: Local Parquet / Arrow On-Demand Timeframe Resampling

- **Goal:** Make switching timeframes (`1m → 3m → 5m → 15m → 30m → 1h → 4h → 1D`) instantaneous (`< 15 ms`) and 100% offline-capable once base bars or ticks are cached in `.atvault` Parquet.
- **Concrete Changes:**
  1. **Rust On-Demand Resampler (`crates/avalon-storage/src/resample.rs`):**
     - Reads locally stored `1m` (or tick) Apache Parquet / Arrow IPC files in `<AVALON_HOME>/vault/` and aggregates into any arbitrary target interval (`2m`, `3m`, `5m`, `15m`, `45m`, `2h`, `4h`, `1D`, `1W`) using zero-float `i64` OHLCV rules (`first(open)`, `max(high)`, `min(low)`, `last(close)`, `sum(volume)`), respecting session alignment.
     - Automatically verified against the formally proved `bend/avalon_core.bend` candle aggregation & volume-conservation laws.
  2. **Frontend Fallback & Cache-First Loader:**
     - When switching timeframes in `apps/desktop`, check local `.atvault` resampler first for instant render, then reconcile only the trailing live delta from the active WS/REST feed.
- **Target Files:**
  - `crates/avalon-storage/src/resample.rs` (new)
  - `crates/avalon-ipc/src/commands.rs`
  - `packages/ipc-client/src/candle-history-cache.ts`
- **Acceptance Criteria:**
  - Resampling `100,000` `1m` bars into `15m` / `1h` / `4h` completes in `< 15 ms` on Apple M2 with exact volume conservation (`sum(1m.vol) == sum(resampled.vol)`).
  - Offline timeframe switching works with zero network requests (`SV-01`).

**Implementation checkpoint (December 4).** `crates/avalon-storage/src/resample.rs` implements zero-float (`i64`) timeframe parsing (`parse_timeframe_ns`), OHLCV bar resampling (`resample_ohlc_bars`), tick-to-bar aggregation (`resample_ticks_to_bars`), and row-group-pruned Parquet resampling (`resample_parquet_bars`). Release tests verified exact `i128` volume and trade-count conservation across 100,000 `1m` bars into `15m`, `1h`, and `4h` (all 5 `avalon-storage` tests completed in 0.04 s total). `apps/desktop/src/data/candle-history-cache.ts` adds `resampleCachedCandleBars` and `readCachedCandleHistoryOrResample` for offline timeframe fallback from cached lower-timeframe bars. The chart uses this fallback when the target timeframe has no cached series. A browser fixture switched from 1m to 5m with zero external history requests. The chart’s native Parquet cache lookup remains pending.

---

### WP-8 — Deterministic Rust backtests

Move the built-in strategy path used by the desktop backtest panel onto a background Rust replay job. The current `apps/desktop/src/replay/backtest-engine.ts` uses JavaScript numbers for accounting and fills a close-derived signal at that close. Start with one EMA crossover end to end. Record the signal time and first eligible fill time independently. For bar data, default a close-derived market order to the next available open. Expose same-close execution as an explicit assumption.

Reuse the paper OMS for fixed-point prices, quantities, fees and P&L. Record the dataset hash, strategy revision, inputs, seed, fees, latency, slippage and fill model in each run manifest. Label bar-only results. Add trade/quote fills, conservative L2 queue fills and later L3 matching as supported by the recorded feed and ADR-0007. Feed the resulting trade ledger to the existing panel and WP-4 analytics.

**Acceptance.** Stepped and batch runs over the same fixture yield identical fills, fees and final equity. A gap between signal close and next open fills at the open under the default rule. A limit order behind recorded L2 volume stays pending when a touch fails to clear the queue. Cancelling a job leaves the chart responsive.

**Implementation checkpoint (December 4).** The local EMA research path uses a fresh paper journal per trial, next-open market fills, a per-side fee, zero slippage and a closing-price mark for open positions. The desktop entry is **Backtest → Research**. The existing Auto Backtest uses its original execution model. To reproduce a research trial from the repository root, run `cargo run -p avalon-replay --bin ema-backtest < request.json`. The JSON object contains `bars` (ordered records with integer `open_ns`, `close_ns`, `open_e9`, `close_e9`) and `params` (`fast`, `slow`, `qty_e9`, `fee_bps`, `capital_micros`). Prices and quantities use billionths. Monetary outputs use millionths. The command returns the input hash, fills, final equity and maximum drawdown measured at bar closes.

### WP-9 — Local parameter sweeps and walk-forward validation

Let the user choose a strategy, input ranges, trial budget and objectives. Start with a grid or seeded sample. Prepare strategy code and historical data once, reset strategy and account state per trial, and keep the trial ledger locally. Show the default settings alongside candidates, including trade count, net return, drawdown and profit factor. Show neighboring settings and the return/drawdown frontier so users can distinguish a stable region from a single exceptional run.

Implement the chronological splits in R07. Select settings on training windows, purge overlapping observations and apply an embargo sized for lookback and holding period. Stitch forward results and reserve a separate final holdout. Report which data and fill model produced every score.

**Acceptance.** A saved sweep reproduces its candidates, rankings and forward equity curve with the same seed and manifest. Changing future data cannot change an earlier selection. A cancelled sweep retains completed trials. Benchmark repeated trials on a pinned dataset with the chart open and publish the measured throughput and chart responsiveness.

**Implementation checkpoint (December 4).** The Research strategy picker supports EMA crossover, RSI mean reversion and Donchian breakout. EMA compares fast/slow pairs, RSI uses Wilder smoothing and the 30/70 threshold exits, and Donchian compares the close with the prior channel's highs and lows. Each strategy accepts up to 64 settings and uses the same next-open fill model. Saved runs are grouped by strategy. The CLI keeps reading legacy EMA requests. For RSI or Donchian, set `params.strategy` to `rsi_reversion` or `donchian_breakout`, use `fast` as the lookback and set `slow` to zero. Donchian also requires `high_e9` and `low_e9` on every bar. Walk forward initially trains on half the completed bars, leaves an embargo equal to the longest candidate lookback, and evaluates complete forward windows independently. Selection maximizes training ending equity, breaking ties by declared order. The CLI accepts an optional `walk_forward` object with `initial_training_bars`, `embargo_bars`, `forward_bars` and `periods` (ordered fast/slow pairs, with a zero second value for single-lookback strategies). Each forward result starts flat and warms up on its own bars. These window balances must not be added together as a portfolio equity curve. Each desktop grid sweep stores the exact input bars and settings in `research/<run ID>/request.json` under the Avalon data directory. Completed trials write individual JSON files with the fills and bar hash. Passing the saved request to `ema-backtest` replays the declared grid against the archived bars in the original order. Cancelling stops the current trial at a bar boundary and keeps the completed trials. The 30 most recent completed or cancelled sweeps can be reopened for the selected strategy, symbol, timeframe and source. Each saved trial exposes its signal and fill timestamps, price, side, quantity and fee. To finalize a holdout, add `holdout_bars` to the CLI request and run `cargo run -p avalon-replay --bin ema-backtest -- --finalize-dir new-experiment < request.json`. The command reserves the final bars after a separate embargo and saves `selection.json` before scoring them. The one-shot output directory then holds `report.json`, including the forward windows and separate holdout result. Reusing the same directory is rejected. If final scoring fails, the frozen selection remains available for inspection. This is a local CLI workflow. An AI proposal worker will require separate access to development data and no access to the finalization command or holdout files. Desktop walk-forward runs now persist the selected and default trials for each completed window. Reopening a run shows their per-window and combined P&L. Cancellation discards the unfinished window and keeps completed comparisons. The combined total sums the independent windows' P&L at fixed size. It does not simulate compounding or supply a continuous equity trajectory.

**Results design references.** Keep the parameter table and forward date ranges visible during comparison. Add a two-parameter sensitivity view when each tested pair has a consistent objective. Open a selected run to inspect the equity and drawdown timelines and the timestamped fills. [QuantConnect optimization results](https://www.quantconnect.com/docs/v2/cloud-platform/optimization/results) · [TradingView Strategy Report](https://www.tradingview.com/support/solutions/43000764138-tradingview-strategy-report-how-to-start/)

### WP-10 — Optional AI strategy experiments

Allow the user to start a bounded research session with a baseline, permitted parameters or strategy edits, objective, trial limit and time budget. The model proposes one versioned change with a hypothesis. The local runner evaluates it through WP-9 and returns development results for the next proposal. Save the parent revision, diff, rationale, results and rejection reason for every trial. Compare the AI with a seeded parameter search given the same trial budget.

Freeze the selected revision before scoring the final holdout. Keep that data and its scores inaccessible to the proposal loop. A human reviews the final comparison. The research interface has access only to simulations and experiment records, consistent with WP-5’s execution boundary.

**Acceptance.** Replay a saved candidate independently from its manifest. Demonstrate that failed and losing trials remain visible, budget exhaustion stops scheduling, and holdout results cannot enter a subsequent proposal in the same experiment.


**Implementation checkpoint (December 4).** The local `strategy-experiment development.json new-output-dir` CLI accepts one model proposal per line. Its development request takes `bars` and `baseline` in the same fixed-point format as `ema-backtest`, an `allowed` list of parameter pairs excluding the baseline, `objective` (`net_pnl` or `smallest_drawdown`), `trial_limit`, `time_limit_ms`, `seed`, `initial_training_bars`, `embargo_bars`, and `forward_bars`. Start the command before connecting the client’s proposal loop. The first stdout record describes the baseline and permitted changes. Send lines such as `{"parent_revision":"baseline","settings":[8,24],"hypothesis":"A shorter slow period may respond faster to reversals."}`. Each attempt saves the parent settings, proposed settings, hypothesis, and outcome or rejection. The comparison uses the same attempt limit and an equal time allowance for a seeded shuffle of the permitted pairs. It reports P&L as the fixed-size sum across independent forward windows and drawdown as the largest single-window closed-bar drawdown.

The experiment directory keeps `development.json`, per-trial JSON and complete forward-fold results, and `comparison.json`. Replay a candidate independently with `ema-backtest` using the saved bars, baseline fees and size, and a walk-forward schedule containing only that candidate. For final scoring, stop the model client. Run `strategy-experiment --finalize experiment-dir holdout.json` with separate `embargo` and `bars` arrays. The command requires chronologically disjoint data and the experiment’s embargo length, freezes all three settings in `final/selection.json`, then writes the baseline, model selection, and seeded selection results to `final/report.json`. Finalization can run once per experiment directory. The CLI protocol is ready for a proposal client. Desktop model configuration and a native experiment view remain pending.

---

## 3. Governance & Verification Checklist

Every work package (`WP-1`–`WP-10`) must pass before merge:
- [ ] `bash scripts/ci/check-no-floats.sh` & `bash scripts/ci/check-no-legacy-prefix.sh`
- [ ] `node scripts/ci/check-npm-policy.mjs` (zero `AGPL-3.0`, `GPL-3.0`, or `dockview-enterprise` in core lockfiles)
- [ ] `pnpm bend:verdict && pnpm bend:build` (formal invariants green)
- [ ] `cargo test --workspace --release` + `pnpm typecheck && pnpm test`
- [ ] Visual screenshot inspection of every UI addition (`docs/UI-SYSTEM.md`) — dark + light mode, clean TradingView-style chrome with zero clutter.
