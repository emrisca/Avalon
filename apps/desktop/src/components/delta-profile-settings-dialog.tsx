import {
  DEFAULT_DELTA_PROFILE_SETTINGS,
  type DeltaProfileAnchorMode,
  type DeltaProfileSettings,
} from "../render/delta-profile";

export interface DeltaProfileSettingsDialogProps {
  open: boolean;
  settings: DeltaProfileSettings;
  onChange: (next: DeltaProfileSettings) => void;
  onClose: () => void;
}

export function DeltaProfileSettingsDialog({
  open,
  settings,
  onChange,
  onClose,
}: DeltaProfileSettingsDialogProps) {
  if (!open) return null;

  const update = (patch: Partial<DeltaProfileSettings>) => {
    onChange({ ...settings, ...patch });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Delta Profile Settings"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[380px] rounded-xl border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#141720)] text-[var(--app-text,#e5e7eb)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--app-border,#2a2e39)] px-4 py-3">
          <div className="text-sm font-semibold text-[var(--app-text-strong,#ffffff)]">
            Delta Profile Settings
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Delta Profile Settings"
            className="flex h-6 w-6 items-center justify-center rounded text-[var(--app-muted,#9ca3af)] hover:bg-white/10 hover:text-white"
          >
            ×
          </button>
        </div>

        <div className="space-y-3.5 p-4 text-xs">
          {/* Anchor Mode */}
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="dp-anchor-mode" className="text-[var(--app-muted,#9ca3af)]">
              Anchor Mode
            </label>
            <select
              id="dp-anchor-mode"
              value={settings.anchorMode}
              onChange={(e) => update({ anchorMode: e.target.value as DeltaProfileAnchorMode })}
              className="h-7 rounded border border-[var(--app-border,#2a2e39)] bg-[var(--app-input-bg,#0d0f14)] px-2 text-xs text-[var(--app-text-strong,#f4f4f5)] outline-none"
            >
              <option value="session">Session (00:00 UTC)</option>
              <option value="visible">Visible Range</option>
            </select>
          </div>

          {/* Row Resolution */}
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="dp-rows" className="text-[var(--app-muted,#9ca3af)]">
              Price Rows ({settings.rows})
            </label>
            <input
              id="dp-rows"
              type="range"
              min={20}
              max={80}
              step={4}
              value={settings.rows}
              onChange={(e) => update({ rows: Number(e.target.value) })}
              className="w-36 accent-[#10b981]"
            />
          </div>

          {/* Profile Width */}
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="dp-width" className="text-[var(--app-muted,#9ca3af)]">
              Profile Width ({settings.widthPct}%)
            </label>
            <input
              id="dp-width"
              type="range"
              min={5}
              max={20}
              step={1}
              value={settings.widthPct}
              onChange={(e) => update({ widthPct: Number(e.target.value) })}
              className="w-36 accent-[#10b981]"
            />
          </div>

          {/* Opacity */}
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="dp-opacity" className="text-[var(--app-muted,#9ca3af)]">
              Opacity ({Math.round(settings.opacity * 100)}%)
            </label>
            <input
              id="dp-opacity"
              type="range"
              min={20}
              max={100}
              step={5}
              value={Math.round(settings.opacity * 100)}
              onChange={(e) => update({ opacity: Number(e.target.value) / 100 })}
              className="w-36 accent-[#10b981]"
            />
          </div>

          {/* Colors */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-[var(--app-muted,#9ca3af)]">Positive / Negative Colors</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Positive delta color"
                value={settings.posColor}
                onChange={(e) => update({ posColor: e.target.value })}
                className="h-6 w-8 cursor-pointer rounded border border-[var(--app-border,#2a2e39)] bg-transparent"
              />
              <input
                type="color"
                aria-label="Negative delta color"
                value={settings.negColor}
                onChange={(e) => update({ negColor: e.target.value })}
                className="h-6 w-8 cursor-pointer rounded border border-[var(--app-border,#2a2e39)] bg-transparent"
              />
            </div>
          </div>

          {/* Toggles */}
          <label className="flex cursor-pointer items-center justify-between gap-2 pt-1">
            <span className="text-[var(--app-muted,#9ca3af)]">Show Delta Values on Bars</span>
            <input
              type="checkbox"
              checked={settings.showValues}
              onChange={(e) => update({ showValues: e.target.checked })}
              className="h-4 w-4 accent-[#10b981]"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="text-[var(--app-muted,#9ca3af)]">Show Net Delta Badge</span>
            <input
              type="checkbox"
              checked={settings.showNetDeltaBadge}
              onChange={(e) => update({ showNetDeltaBadge: e.target.checked })}
              className="h-4 w-4 accent-[#10b981]"
            />
          </label>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--app-border,#2a2e39)] px-4 py-2.5">
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_DELTA_PROFILE_SETTINGS })}
            className="rounded px-2.5 py-1 text-xs text-[var(--app-muted,#9ca3af)] hover:bg-white/5 hover:text-white"
          >
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-[#2962ff] px-3.5 py-1 text-xs font-medium text-white hover:bg-[#1e53e5]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
