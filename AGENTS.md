# Repository Agent Guidelines (`AGENTS.md`)

## Commands & Environment

- Set `export CARGO_TARGET_DIR=$HOME/.cache/avalon-target` before every `cargo` command. Never create a `target/` directory inside this Obsidian vault.
- Install dependencies with `pnpm`. If a release-age policy blocks an install, stop and ask the user. Do not change the policy.
- Frontend typecheck and build: `<e.g. pnpm --filter @avalon/desktop build>`
- Rust check: `export CARGO_TARGET_DIR=$HOME/.cache/avalon-target && cargo check --manifest-path <path/to/Cargo.toml>`
- Test suite: `<e.g. pnpm test>`

## Repo Layout

- `apps/desktop/`: Tauri v2 + React desktop app (`src/styles.css` holds global styles).
- `packages/ui-chrome/`: Shared UI primitives (`src/primitives.tsx`).
- `docs/UI-SYSTEM.md`: Authoritative frontend UI specification.

## UI Kit & Styling Rules

1. **Primitives & Spec:**
   - Follow [`docs/UI-SYSTEM.md`](./docs/UI-SYSTEM.md) for all frontend UI work.
   - Build every control, modal, dialog, toggle, input, select, button, menu, tab, form, and color picker with `@avalon/ui-chrome` (`packages/ui-chrome/src/primitives.tsx`).
   - Match the corresponding [`https://www.shadcn.io/ui`](https://www.shadcn.io/ui) pattern.
   - Keep `@ui-sdk/react` and `@ui-sdk/core` (`Apache-2.0`, `https://ui-sdk.dev/docs`) installed via `pnpm`.

2. **New `@ui-sdk/react` Components (Required Steps):**
   3. Read `node_modules/@ui-sdk/react/docs/llms.txt`.
   4. Read `core.md` and `rendering.md` when you build new primitives.
   5. Inspect `node_modules/@ui-sdk/core/dist/web.css` for opinionated defaults (such as white borders, fixed dimensions, or `margin-inline-start: auto` on `switch-thumb`).
   6. Neutralize those defaults inside `@layer components` in `apps/desktop/src/styles.css` before you use the `[data-slot="..."]` primitive.

7. **Theme Tokens & Icons:**
   - Style all chrome outside the chart canvas with App Appearance CSS variables (`--app-chrome-bg`, `--app-panel-bg`, `--app-surface-bg`, `--app-border`, `--app-accent`) and fallbacks.
   - Keep `Settings -> Appearance` uniform across panels, bars, and modals without changes to the chart canvas.
   - Use standard radii (`rounded-md` controls, `rounded-lg` cards, `rounded-xl` modals), heights (`h-7`, `h-8`, `h-9`), and focus rings (`--app-accent`).
   - Source all icons from [`https://www.shadcn.io/icons/tag/finance`](https://www.shadcn.io/icons/tag/finance) or [`https://www.shadcn.io/icons`](https://www.shadcn.io/icons) (Lucide / Tabler).
   - Use `<SettingsCogIcon />` from `@avalon/ui-chrome` for Settings buttons. Never use sun-ray or plain hexagon icons.

4. **Live UI Verification:**
   - Inspect every new or edited control in a live render before you finish.
   - Capture screenshots in ON, OFF, hover, and open states to verify alignment and contrast.
   - If your environment cannot open a live window or capture screenshots, state that gap explicitly in your final report.

## Performance, Safety & Repo Guardrails

- **Hot Paths:** Keep React reconciliation out of `60 fps` chart rendering (Lightweight Charts v5 + Canvas2D/WebGL2) and `30+ Hz` DOM Ladder or Time & Sales updates.
- **Financial Math:** Use fixed-point integers (`i64` / `i128`) for prices, ticks, and quantities. Never use IEEE-754 `f64` for money, tick math, or order quantities.
- **Execution Safety:** Never place live broker orders or store real credentials in development, spikes, or tests. Use paper, sandbox, or local mocks only, with `live_armed: false` by default.
- **License:** Keep the repo `Apache-2.0` with zero proprietary runtime dependencies. Hard-block `dockview-enterprise`. Use MIT `dockview`, `dockview-core`, or `dockview-react` only.
- **Platforms:** Support macOS (Apple Silicon and Intel) and Windows 10/11 for `v0.1`-`v1.0`. Keep Rust and Web abstractions portable for future Linux support.