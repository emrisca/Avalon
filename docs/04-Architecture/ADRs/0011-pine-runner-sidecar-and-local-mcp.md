---
title: "ADR-0011: Process-Isolated Pine Runner Sidecar, Unified Study Visual Contract, Local MCP Server & Public Macro/Continuous Feeds"
type: adr
status: accepted
phase: Post-v0.1.12 / v0.2–v0.5
owner: orchestrator
updated: 2026-12-03
code_refs:
  - docs/01-Charter/Constraints.md
  - docs/02-Research/QuantPad-Audit.md
  - docs/04-Architecture/ADRs/0001-license-brand-and-platform-scope.md
  - docs/04-Architecture/ADRs/0005-study-runtime-and-scripting-language.md
  - docs/04-Architecture/ADRs/0007-backtest-engine-adopt-vs-build.md
  - docs/04-Architecture/ADRs/0008-market-data-provider-abstraction-and-provenance.md
  - docs/05-Roadmap/QuantPad-Adoption-Plan.md
  - docs/06-Risk/License-Registry.md
---

# ADR-0011: Process-Isolated Pine Runner Sidecar, Unified Study Visual Contract, Local MCP Server & Public Macro/Continuous Feeds

- **Status:** `accepted`
- **Date:** `2026-12-03`
- **Owner:** `orchestrator` (approved by Abel)
- **Scope:** Allegedly (`Apache-2.0`), macOS (Apple Silicon + Intel) & Windows 10/11 first *(Linux deferred post-v1.0)*
- **Extends:** [[0005-study-runtime-and-scripting-language|ADR-0005]], [[0007-backtest-engine-adopt-vs-build|ADR-0007]], [[0008-market-data-provider-abstraction-and-provenance|ADR-0008]]

---

## 1. Context & Problem Statement

A technical audit of QuantPad (`quantpad.ai`, `quantpad.ai/data`, and `github.com/QuantPad/pine-runner`, recorded in [[QuantPad-Audit]]) highlighted four high-leverage capabilities that significantly improve trader productivity without compromising Allegedly's local-first, `$0`-core, `Apache-2.0` architecture:

1. **Pine Script® v5/v6 Compatibility Without Core License Contamination:** `ADR-0005` established that no permissive FOSS Pine v5/v6 runtime exists (`pinets` and `@quantpad/pine-runner` are `AGPL-3.0-only`). However, QuantPad demonstrated that running `pinets` inside a strictly **process-isolated external CLI sidecar** over a clean `scan` / `run` JSON protocol decouples Pine execution from the host terminal's license boundary while delivering immediate `input.*` Settings UI generation and full Pine visual output.
2. **Unified Study Visual Output Across Runtimes:** As Allegedly grows from Tier-1 Native Rust + Tier-3 Luau (`v0.1`) to Tier-2 Wasmtime (`v0.2`) and an optional Pine sidecar, each runtime needs a single canonical visual artifact contract (`plots`, `fillBands`, `hlines`, `barColors`, `drawings`, `tables`, `strategyState`) rather than ad-hoc renderer glue.
3. **Zero-Cost Local AI Integration (`allegedly-mcp`):** Rather than charging SaaS token fees or embedding cloud LLM telemetry (`Constraints` #2, #3, `SV-01`), Allegedly can expose a strictly opt-in, localhost-only / `stdio` **Model Context Protocol (MCP)** server so traders connect Claude Desktop, Cursor, or OpenMausBot directly to their live chart, order-flow data, and replay post-mortems on their own AI plan.
4. **Broader `$0` Historical & Macro Data:** Traders need `$0` official macro series (**FRED**), equity filing/earnings context (**SEC EDGAR**), standard **Databento continuous futures symbology** (`.v.0` / `.c.0` / `.n.0` / `.FUT`), and instant offline timeframe switching via local Parquet on-demand resampling.

---

## 2. Decision

1. **Adopt an Opt-In, Arm's-Length Process-Isolated Pine Runner Sidecar (`AGPL-3.0-only` Boundary):**
   - Allegedly core (`Apache-2.0`) will **NEVER** link, bundle, or list `pinets` or `@quantpad/pine-runner` in `Cargo.toml` or `package.json`.
   - Instead, `apps/desktop/src-tauri` will supervise an optional, separately installed external child process (`allegedly-pine-sidecar`) communicating strictly via an arm's-length JSON `scan` / `run` protocol over temp files / `stdio`, with hard wall-clock timeouts (`5,000 ms`), memory caps, and explicit NaN/Infinity sentinel encoding.
   - Any Allegedly-maintained wrapper around `@quantpad/pine-runner` / `pinets` MUST live in a separate `AGPL-3.0-only` repository/package with full Corresponding Source published.
   - Native Rust (`Tier 1`), Wasmtime (`Tier 2`), and embedded Luau (`Tier 3`) remain Allegedly's primary high-frequency, zero-IPC-overhead study runtimes (`ADR-0005`).

2. **Lock a Unified `StudyVisualArtifact` Contract (`WP-2`):**
   - Define a single versioned visual contract (`meta`, `inputs`, `plots`, `fillBands`, `hlines`, `barColors`, `drawings`, `tables`, optional `strategyState`) shared across Native Rust, Wasmtime, Luau, and the Pine sidecar.
   - Auto-generate TradingView-style **Inputs / Style / Visibility** settings panels from `StudyVisualArtifact.inputs` using Allegedly's shared `packages/ui-chrome/src/primitives.tsx` components.

3. **Build an Opt-In, Execution-Free Local MCP Server (`crates/allegedly-mcp`, `WP-5`):**
   - Disabled by default (`mcp.enabled = false`, zero listening sockets at boot — preserves `SV-01`).
   - Supports `stdio` and `127.0.0.1` localhost HTTP only (never `0.0.0.0`).
   - Strictly **read-only for execution**: exposes chart state, symbol search, historical/resampled bars, order-flow summaries, backtest/replay session & pre-entry orderflow post-mortems (`WP-4`), and user-confirmed study preview — **zero** live OMS order-placement, cancel, or credential endpoints (`ADR-0009`).

4. **Adopt `$0` Public Macro/Fundamental Adapters, Continuous Futures Symbology & Local Parquet Resampling (`WP-6`, `WP-7`):**
   - Add public `$0` **FRED** (`FRED:*`) and **SEC EDGAR** (`10-K`/`10-Q`/`8-K` markers) adapters under `allegedly-ingest` with honest `ProvenanceTier` labeling (`ADR-0008`).
   - Support Databento continuous futures notation (`.v.0` volume roll, `.c.0` calendar roll, `.n.0` OI roll, `.FUT` chain) with Unadjusted, Back-Adjusted, and Ratio-Adjusted roll modes.
   - Add local `allegedly-storage` Parquet/Arrow on-demand timeframe resampling (`i64` zero-float, verified against `bend/allegedly_core.bend` volume-conservation invariants) for `< 15 ms` offline timeframe switching.

---

## 3. Consequences

### Positive
- **Zero License Contamination:** Core Allegedly stays 100% `Apache-2.0`, passing `cargo-deny` and `check-npm-policy.mjs` with zero `AGPL-3.0` / `GPL-3.0` dependencies in core lockfiles.
- **Immediate TradingView Script Portability:** Traders can paste existing Pine Script v5/v6 indicators and get auto-generated Settings dialogs and full visual parity without waiting for a clean-room transpiler.
- **Zero-Cost AI Quant Workflow:** Any MCP-compatible AI client can audit replay post-mortems, inspect footprint imbalances, and iterate on indicators locally at `$0` platform cost.
- **Faster Offline Charting:** On-demand Parquet resampling removes redundant network round-trips when switching timeframes.

### Trade-Offs & Guardrails
- **Sidecar Latency vs. Native/Luau:** The Pine sidecar pays Node child-process startup (`~80–250 ms` per run), making it ideal for bar-close / historical studies and strategy iteration, while **Native Rust / Wasmtime / Luau** remain mandatory for sub-millisecond live-tick / order-flow studies (`KC-06`).
- **Legal Review Discipline:** Before distributing any official installer that bundles or auto-downloads the separate `AGPL-3.0-only` Pine sidecar, verify Corresponding Source distribution mechanics per `License-Registry.md` (`[ATTORNEY REVIEW RECOMMENDED]` for bundled distribution; user-installed external CLI carries zero core linkage).
- **Execution Air-Gap:** `allegedly-mcp` must be covered by an automated CI manifest test asserting that zero OMS mutation tools are registered.

---

## 4. Implementation Tracking

All seven work packages (`WP-1` through `WP-7`) are sequenced with exact file targets and acceptance criteria in [[QuantPad-Adoption-Plan]].
