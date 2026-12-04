# QuantPad Platform, Data & `pine-runner` Audit for Allegedly

- **Researched:** 2026-12-03
- **Sources:**
  - `https://quantpad.ai/` (platform, live CME workspace, Monitors, Quant Copilot, MCP connector)
  - `https://quantpad.ai/data` (historical schemas, Databento-style symbology, Arrow bulk streaming, 4 data access paths)
  - `https://github.com/QuantPad/pine-runner` (`@quantpad/pine-runner`, AGPL-3.0-only, wraps `pinets@0.9.27`)

---

## 1. Executive Summary: What Makes QuantPad Special

QuantPad ($169.99/mo + $16/mo retail CME) is not just a charting app — it unifies **four layers** into one workspace:
1. **Live low-latency charting + order flow** (candles, liquidity heatmap, 10-level order book with tick-aggregation buttons `1 / 2 / 5 / 10` & "Open book as table", Time & Sales, Options chain).
2. **Full Pine Script v5/v6 execution** via a **process-isolated child runner** (`@quantpad/pine-runner`) that auto-scans `input.*` declarations into a native Settings UI and normalizes plots, fill bands, hlines, bar colors, drawings, tables, and strategy state into a single clean chart artifact schema.
3. **Institutional historical data schemas** (nanosecond-stamped trades/quotes/10-level depth with `order_count`, Databento continuous futures symbology `ES.v.0` / `ES.c.0` / `ES.n.0` / `ES.FUT`, Arrow bulk streaming, plus free macro/fundamental feeds: **FRED** + **SEC EDGAR**).
4. **AI-native workflow & MCP server** (`quantpad.ai/api/mcp/workspace`) — lets traders connect Claude / ChatGPT / Cursor directly to their workspace + custom live "Monitors" (e.g. Breeden-Litzenberger options-implied density, order-flow-at-entries analysis, P&L by regime).

---

## 2. Highest-Value Ideas to Adopt into Allegedly (Prioritized)

### Tier 1 — High Impact, Fast Wins (v0.2.x)

#### 1. Process-Isolated Pine Script Runner (`scan` + `run` Protocol)
- **What QuantPad does:** Wraps `pinets` (`AGPL-3.0-only`) in a standalone child process (`node dist/main.mjs <requestFile>`) communicating purely via an arm's-length JSON envelope (`scan` for input schema introspection → auto-generated Settings modal; `run` for OHLCV → normalized `NormalizedPineVisuals` + bounded `strategyState`, with a NaN/Infinity sentinel codec so Pine `na` isn't corrupted to `null`).
- **Why it's huge for Allegedly:**
  - Right now, pasting a TradingView Pine Script (like your VWAP Key Levels or Trading Sessions scripts!) requires manually porting it to TypeScript or Luau.
  - With a process-isolated Pine runner sidecar (or Tauri sidecar child process), users can **paste any Pine Script directly into Allegedly's Indicators → My Scripts** and immediately get:
    - Auto-generated Inputs/Style Settings modal from `scan`
    - Plots, fill bands, hlines, bar colors, lines/boxes/labels, and tables rendered on Allegedly's chart
    - Strategy backtest metrics from `strategyState`
- **Licensing note (CRITICAL):** `@quantpad/pine-runner` and `pinets@0.9.27` are **AGPL-3.0-only**.
  - If Allegedly stays open-source or ships a separate-process sidecar whose Corresponding Source is published (exactly how QuantPad mirrors `QuantPad/pine-runner` under AGPL-3.0), the arm's-length process boundary keeps the main Allegedly desktop app cleanly separated.
  - Even better: we can design our own **normalized study visual contract** (`overlays`, `fillBands`, `hlines`, `barColors`, `drawings`, `tables`, `strategyState`) shared across **both** our native Rust/Luau engine and an optional Pine runner sidecar!

#### 2. SuperDOM Tick-Grouping Buttons (`1 / 2 / 5 / 10`) & Order Count (`order_count`)
- **What QuantPad does:** Right in the Order Book header, they put 1-click tick-aggregation buttons (`1`, `2`, `5`, `10`) plus an "Open book as table" view and per-level order count.
- **What Allegedly already has:** Our `LiveL2BookLevel` IPC struct **already carries `order_count: u32`** and we just built the 6-column SuperDOM (VOL · P/S · BID · PRICE · ASK · P/S).
- **Adopt:** Add `1 / 2 / 5 / 10` tick-grouping pills to `DomLadderPanel` (massive usability win on BTC where $0.01/$0.50 ticks are too granular!) and display `order_count` when provided by the exchange.

#### 3. Local MCP Server for Allegedly (`allegedly-mcp`)
- **What QuantPad does:** Exposes an MCP endpoint so Claude, ChatGPT, Codex, or Cursor can query bars, search symbols, inspect backtests, and ask *"What was the order flow doing right before each of my 327 entries?"* using the user's own AI plan at $0 extra cost.
- **Why it's a killer feature for Allegedly:**
  - Allegedly already has a local Rust runtime (`allegedly-app`) with DuckDB/Parquet/SQLite storage, live feeds, replay backtest results, and drawing/indicator state.
  - Exposing a local stdio/HTTP MCP server from Allegedly lets **you (or any AI assistant)** inspect your live chart, query your backtest trades vs. order flow, check regime P&L, or inject custom studies directly into the running terminal!

#### 4. Free Macro & Fundamental Datasets (**FRED** + **SEC EDGAR**)
- **What QuantPad does:** Bundles **FRED** (Fed rates, CPI, yields, liquidity) and **SEC EDGAR** (10-K/10-Q/8-K filings) alongside market data.
- **Adopt:** Both FRED and SEC EDGAR are **100% public / free**! Adding a lightweight FRED macro overlay/calendar & SEC filing marker feed in Allegedly costs `$0` and immediately elevates macro/equity research.

---

### Tier 2 — Medium-Term Architectural Upgrades (v0.3.x – v0.5.x)

#### 5. Databento-Standard Continuous Futures Symbology (`ES.v.0`, `ES.c.0`, `ES.n.0`, `ES.FUT`)
- **What QuantPad does:** Uses clean continuous-contract suffixes (`.v.0` volume-rolled front month, `.c.0` calendar-rolled, `.n.0` open-interest-rolled, `.FUT` whole chain) with explicit unadjusted vs. back-adjusted vs. ratio-adjusted toggle.
- **Adopt:** Standardize Allegedly's futures symbol resolver (`NQ1!`, `ES1!`, `GC1!`) to support Databento's exact `.v.0` / `.c.0` / `.n.0` roll rules when a user plugs in a Databento API key.

#### 6. Unified Normalized Visual Artifact Contract for Custom Studies & "Live Monitors"
- **What QuantPad does:** Every Pine indicator or AI-generated Monitor outputs a clean, typed visual artifact (`overlays`, `fillBands`, `hlines`, `barColors`, `drawings`, `tables`), plus custom standalone "Monitor" panes (e.g. options density, orderflow-at-entry analytics, regime P&L breakdown).
- **Adopt:** Extend Allegedly's study output contract (`allegedly-studies` + `chart-panel.tsx`) beyond simple line series to support `fillBands`, `hlines`, `barColors`, `labels/boxes`, and `tables` — unlocking TradingView-parity custom indicators in both Luau and Pine!

#### 7. Trade-Entry Orderflow Post-Mortem & Regime Analytics (Replay / Backtest)
- **What QuantPad does:** Lets traders analyze backtest results by **market regime**, **overnight vs. RTH session**, and **exact order flow (delta/depth/tape) right before every entry**.
- **Adopt:** Upgrade Allegedly's Bar Replay / Backtest Summary panel to slice P&L by **Trading Session (Tokyo / London / NY / Overnight)** and show **pre-entry orderflow delta & imbalance** for each trade!

#### 8. Arrow / Parquet Bulk Historical Pipeline
- **What QuantPad does:** Streams bulk historical pulls as Apache Arrow and resamples coarser timeframes on demand from stored 1s/1m/1h/1D bars.
- **What Allegedly already has:** `allegedly-storage` already uses `arrow-ipc` + `parquet`! Wiring local Parquet tick/bar caching + on-demand resampling from 1m bars will make timeframe switching **100% instantaneous (0ms network)** for cached symbols.

---

## 3. What NOT to Copy
- **Cloud-hosted CME redistribution ($169.99/mo SaaS + Chicago colocation):** Allegedly's superpower is being a **local-first, $0-platform-fee native desktop terminal** where the user brings their own free feeds (Vest, Kraken, Coinbase) or BYO API keys (Databento, Polygon, Rithmic/IBKR) with zero monthly platform rent.
- **In-process AGPL linking:** Never import `pinets` directly into Allegedly's proprietary/MIT frontend bundle — always keep any AGPL Pine runner strictly behind an arm's-length child-process JSON boundary (just like `QuantPad/pine-runner`).

---

## 4. Recommended Next Implementation Order
1. **SuperDOM `1 / 2 / 5 / 10` tick grouping** (tiny, immediate UX win on BTC/ETH).
2. **Unified Study Visual Contract** (`overlays`, `fillBands`, `hlines`, `barColors`, `tables`) + **Process-Isolated Pine Script Runner** (paste any TradingView Pine Script directly into Allegedly!).
3. **Replay/Backtest Regime & Session Analytics** (Tokyo/London/NY/Overnight P&L + pre-entry delta).
4. **Local `allegedly-mcp` Server** (connect Claude/Cursor/OpenMausBot straight to your live terminal & backtests).
5. **Free FRED Macro + SEC EDGAR** overlays.
