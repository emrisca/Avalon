import { useId } from "react";
import {
  UiButton,
  UiSelect,
  UiSettingRow,
  UiSwitch,
  useDraggableDialog,
} from "@avalon/ui-chrome";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import {
  DEFAULT_HEATMAP_SETTINGS,
  getPalettePreviewGradient,
  type HeatmapDenomination,
  type HeatmapDisplayMode,
  type HeatmapPaletteId,
  type HeatmapRenderStyle,
  type HeatmapSettings,
} from "../render/orderbook-heatmap";

export interface HeatmapSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: HeatmapSettings;
  onChange: (next: HeatmapSettings) => void;
  onClearHistory?: () => void;
}

const PALETTE_OPTIONS: { value: HeatmapPaletteId; label: string }[] = [
  { value: "thermal", label: "Thermal (Bookmap)" },
  { value: "inferno", label: "Inferno" },
  { value: "cyan_amber", label: "Bid / Ask Split (Cyan · Amber)" },
  { value: "monochrome", label: "Monochrome" },
];

const BUCKET_OPTIONS: { value: string; label: string }[] = [
  { value: "0", label: "Auto (1 tick)" },
  { value: "2", label: "2 ticks" },
  { value: "5", label: "5 ticks" },
  { value: "10", label: "10 ticks" },
  { value: "25", label: "25 ticks" },
  { value: "50", label: "50 ticks" },
];

export function HeatmapSettingsDialog({
  open,
  onOpenChange,
  value,
  onChange,
  onClearHistory,
}: HeatmapSettingsDialogProps) {
  const id = useId();
  const dialogDrag = useDraggableDialog(open);

  const patch = (partial: Partial<HeatmapSettings>) => {
    onChange({ ...value, ...partial });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} closeOnOutsidePress={false}>
      <DialogBackdrop className="fixed inset-0 z-50 bg-transparent" />
      <DialogContent
        style={dialogDrag.dialogStyle}
        className="fixed left-1/2 top-1/2 z-50 flex w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] text-[var(--app-text,#d1d4dc)] shadow-[0_20px_56px_rgba(0,0,0,0.68)]"
      >
        <header
          {...dialogDrag.dragHandleProps}
          className="flex items-center justify-between border-b border-[var(--app-border,#2a2e39)] px-4 py-3"
        >
          <div>
            <DialogTitle className="text-[14px] font-semibold text-[var(--app-text-strong,#f0f3fa)]">
              Order Book Heatmap
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11px] text-[#868c9b]">
              Live L2 resting liquidity walls painted behind candles (Vest, Kraken, Sim).
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close heatmap settings" render={<UiButton variant="ghost" />}>
            ×
          </DialogClose>
        </header>

        <div className="space-y-3.5 px-4 py-3.5 text-[12px]">
          <div className="space-y-1.5">
            <UiSettingRow
              labelId={`${id}-palette`}
              label="Color palette"
              control={
                <UiSelect
                  aria-labelledby={`${id}-palette`}
                  value={value.palette}
                  onChange={(e) => patch({ palette: e.target.value as HeatmapPaletteId })}
                  className="w-[210px]"
                >
                  {PALETTE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </UiSelect>
              }
            />
            <div
              aria-hidden="true"
              style={{ background: getPalettePreviewGradient(value.palette) }}
              className="h-2 w-full rounded-full border border-white/10"
            />
          </div>

          <UiSettingRow
            labelId={`${id}-opacity`}
            label={`Opacity (${Math.round(value.opacity * 100)}%)`}
            control={
              <input
                type="range"
                aria-labelledby={`${id}-opacity`}
                min={15}
                max={100}
                step={1}
                value={Math.round(value.opacity * 100)}
                onChange={(e) => patch({ opacity: Number(e.target.value) / 100 })}
                className="w-40 accent-[#2962ff]"
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-gamma`}
            label={`Contrast curve (${value.contrastGamma.toFixed(2)})`}
            control={
              <input
                type="range"
                aria-labelledby={`${id}-gamma`}
                min={40}
                max={220}
                step={5}
                value={Math.round(value.contrastGamma * 100)}
                onChange={(e) => patch({ contrastGamma: Number(e.target.value) / 100 })}
                className="w-40 accent-[#2962ff]"
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-cutoff`}
            label={`Whale filter (${value.minSizeCutoffPct}% cutoff)`}
            control={
              <input
                type="range"
                aria-labelledby={`${id}-cutoff`}
                min={0}
                max={75}
                step={1}
                value={value.minSizeCutoffPct}
                onChange={(e) => patch({ minSizeCutoffPct: Number(e.target.value) })}
                className="w-40 accent-[#2962ff]"
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-bucket`}
            label="Price aggregation"
            control={
              <UiSelect
                aria-labelledby={`${id}-bucket`}
                value={String(value.bucketTicks)}
                onChange={(e) => patch({ bucketTicks: Number(e.target.value) || 0 })}
                className="w-[155px]"
              >
                {BUCKET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
            }
          />

          <UiSettingRow
            labelId={`${id}-style`}
            label="Heatmap style"
            control={
              <UiSelect
                aria-labelledby={`${id}-style`}
                value={value.style ?? "volumetric"}
                onChange={(e) => patch({ style: e.target.value as HeatmapRenderStyle })}
                className="w-[155px]"
              >
                <option value="volumetric">Volumetric (Beads)</option>
                <option value="classic">Classic (Tiles)</option>
              </UiSelect>
            }
          />

          <UiSettingRow
            labelId={`${id}-denom`}
            label="Denomination"
            control={
              <UiSelect
                aria-labelledby={`${id}-denom`}
                value={value.denomination ?? "coin"}
                onChange={(e) => patch({ denomination: e.target.value as HeatmapDenomination })}
                className="w-[155px]"
              >
                <option value="coin">COIN / Contracts</option>
                <option value="usd">USD Notional</option>
              </UiSelect>
            }
          />

          <UiSettingRow
            labelId={`${id}-display`}
            label="Display mode"
            control={
              <UiSelect
                aria-labelledby={`${id}-display`}
                value={value.displayMode ?? "both"}
                onChange={(e) => {
                  const dm = e.target.value as HeatmapDisplayMode;
                  patch({ displayMode: dm, showCurrentDepthBars: dm !== "heatmap" });
                }}
                className="w-[155px]"
              >
                <option value="both">Heatmap + Profile</option>
                <option value="heatmap">Heatmap only</option>
                <option value="profile">Profile only</option>
              </UiSelect>
            }
          />

          <UiSettingRow
            labelId={`${id}-sensitivity`}
            label="Sensitivity preset"
            control={
              <div className="flex items-center gap-1">
                <UiButton
                  size="xs"
                  variant="secondary"
                  onClick={() => patch({ minSizeCutoffPct: 3, contrastGamma: 0.55 })}
                >
                  High
                </UiButton>
                <UiButton
                  size="xs"
                  variant="secondary"
                  onClick={() => patch({ minSizeCutoffPct: 8, contrastGamma: 0.75 })}
                >
                  Med
                </UiButton>
                <UiButton
                  size="xs"
                  variant="secondary"
                  onClick={() => patch({ minSizeCutoffPct: 22, contrastGamma: 1.15 })}
                >
                  Low
                </UiButton>
              </div>
            }
          />

          <UiSettingRow
            labelId={`${id}-values`}
            label="Show resting size values"
            control={
              <UiSwitch
                aria-labelledby={`${id}-values`}
                checked={Boolean(value.showValues)}
                onCheckedChange={(checked) => patch({ showValues: checked })}
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-edge-bars`}
            label="Right-edge resting depth bars"
            control={
              <UiSwitch
                aria-labelledby={`${id}-edge-bars`}
                checked={value.showCurrentDepthBars}
                onCheckedChange={(checked) => patch({ showCurrentDepthBars: checked })}
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-extend`}
            label="Extend latest walls to right edge"
            control={
              <UiSwitch
                aria-labelledby={`${id}-extend`}
                checked={value.extendLatestToRight}
                onCheckedChange={(checked) => patch({ extendLatestToRight: checked })}
              />
            }
          />
        </div>

        <div className="flex items-center justify-between border-t border-[var(--app-border,#2a2e39)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <UiButton
              variant="ghost"
              size="sm"
              onClick={() => onChange({ ...DEFAULT_HEATMAP_SETTINGS })}
            >
              Reset defaults
            </UiButton>
            {onClearHistory && (
              <UiButton variant="ghost" size="sm" onClick={onClearHistory}>
                Clear buffer
              </UiButton>
            )}
          </div>
          <UiButton variant="default" size="sm" onClick={() => onOpenChange(false)}>
            Done
          </UiButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
