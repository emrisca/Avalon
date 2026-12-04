import { useId } from "react";
import {
  UiButton,
  UiInput,
  UiSelect,
  UiSettingRow,
  UiSwitch,
  useDraggableDialog,
} from "@allegedly/ui-chrome";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import {
  DEFAULT_TRADE_BUBBLES_SETTINGS,
  type TradeBubbleFilterMode,
  type TradeBubbleLabelUnit,
  type TradeBubbleRingStyle,
  type TradeBubblesSettings,
} from "../render/trade-bubbles";

export interface TradeBubblesSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: TradeBubblesSettings;
  onChange: (next: TradeBubblesSettings) => void;
  onClearHistory?: () => void;
}

const FILTER_MODE_OPTIONS: { value: TradeBubbleFilterMode; label: string }[] = [
  { value: "auto_percentile", label: "Auto Percentile (Adaptive)" },
  { value: "min_qty", label: "Minimum Quantity (Base)" },
  { value: "min_notional", label: "Minimum Notional (USD)" },
];

const AGG_WINDOW_OPTIONS: { value: string; label: string }[] = [
  { value: "0", label: "Off (Raw ticks)" },
  { value: "100", label: "100 ms" },
  { value: "250", label: "250 ms (Default)" },
  { value: "500", label: "500 ms" },
  { value: "1000", label: "1,000 ms" },
];

const RING_STYLE_OPTIONS: { value: TradeBubbleRingStyle; label: string }[] = [
  { value: "filled_ring", label: "Bookmap Ring (Translucent)" },
  { value: "hollow_ring", label: "Hollow Outline" },
  { value: "solid", label: "Solid Filled" },
];

const LABEL_UNIT_OPTIONS: { value: TradeBubbleLabelUnit; label: string }[] = [
  { value: "qty", label: "Quantity (e.g. 4.25)" },
  { value: "notional", label: "Notional USD (e.g. $220K)" },
];

export function TradeBubblesSettingsDialog({
  open,
  onOpenChange,
  value,
  onChange,
  onClearHistory,
}: TradeBubblesSettingsDialogProps) {
  const id = useId();
  const dialogDrag = useDraggableDialog(open);

  const patch = (partial: Partial<TradeBubblesSettings>) => {
    onChange({ ...value, ...partial });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} closeOnOutsidePress={false}>
      <DialogBackdrop className="fixed inset-0 z-50 bg-transparent" />
      <DialogContent
        style={dialogDrag.dialogStyle}
        className="fixed left-1/2 top-1/2 z-50 flex w-[min(450px,92vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] text-[var(--app-text,#d1d4dc)] shadow-[0_20px_56px_rgba(0,0,0,0.68)]"
      >
        <header
          {...dialogDrag.dragHandleProps}
          className="flex items-center justify-between border-b border-[var(--app-border,#2a2e39)] px-4 py-3"
        >
          <div>
            <DialogTitle className="text-[14px] font-semibold text-[var(--app-text-strong,#f0f3fa)]">
              Large Trade Bubbles
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11px] text-[#868c9b]">
              Aggressive tape prints plotted directly on price with VWAP burst merging.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close trade bubbles settings" render={<UiButton variant="ghost" />}>
            ×
          </DialogClose>
        </header>

        <div className="max-h-[70vh] space-y-3.5 overflow-y-auto px-4 py-3.5 text-[12px]">
          <UiSettingRow
            labelId={`${id}-filter-mode`}
            label="Filter mode"
            control={
              <UiSelect
                aria-labelledby={`${id}-filter-mode`}
                value={value.filterMode}
                onChange={(e) => patch({ filterMode: e.target.value as TradeBubbleFilterMode })}
                className="w-[210px]"
              >
                {FILTER_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
            }
          />

          {value.filterMode === "auto_percentile" && (
            <UiSettingRow
              labelId={`${id}-pct`}
              label={`Top prints cutoff (P${value.percentileThreshold})`}
              control={
                <input
                  type="range"
                  aria-labelledby={`${id}-pct`}
                  min={50}
                  max={99}
                  step={1}
                  value={value.percentileThreshold}
                  onChange={(e) => patch({ percentileThreshold: Number(e.target.value) })}
                  className="w-40 accent-[#2962ff]"
                />
              }
            />
          )}

          {value.filterMode === "min_qty" && (
            <UiSettingRow
              labelId={`${id}-min-qty`}
              label="Minimum quantity"
              control={
                <UiInput
                  aria-labelledby={`${id}-min-qty`}
                  type="number"
                  min={0}
                  step="any"
                  value={String(value.minQty)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 0) patch({ minQty: n });
                  }}
                  className="w-[140px]"
                />
              }
            />
          )}

          {value.filterMode === "min_notional" && (
            <UiSettingRow
              labelId={`${id}-min-notional`}
              label="Minimum USD notional"
              control={
                <UiInput
                  aria-labelledby={`${id}-min-notional`}
                  type="number"
                  min={0}
                  step={1000}
                  value={String(value.minNotional)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 0) patch({ minNotional: n });
                  }}
                  className="w-[140px]"
                />
              }
            />
          )}

          <UiSettingRow
            labelId={`${id}-agg`}
            label="Sweep merge window"
            control={
              <UiSelect
                aria-labelledby={`${id}-agg`}
                value={String(value.aggregateWindowMs)}
                onChange={(e) => patch({ aggregateWindowMs: Number(e.target.value) || 0 })}
                className="w-[170px]"
              >
                {AGG_WINDOW_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
            }
          />

          <UiSettingRow
            labelId={`${id}-style`}
            label="Bubble style"
            control={
              <UiSelect
                aria-labelledby={`${id}-style`}
                value={value.ringStyle}
                onChange={(e) => patch({ ringStyle: e.target.value as TradeBubbleRingStyle })}
                className="w-[210px]"
              >
                {RING_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
            }
          />

          <UiSettingRow
            labelId={`${id}-colors`}
            label="Buy / Sell colors"
            control={
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-[11px] text-[#9aa3b2]">
                  <span>Buy</span>
                  <input
                    type="color"
                    aria-label="Buy bubble color"
                    value={value.buyColor}
                    onChange={(e) => patch({ buyColor: e.target.value })}
                    className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-[#9aa3b2]">
                  <span>Sell</span>
                  <input
                    type="color"
                    aria-label="Sell bubble color"
                    value={value.sellColor}
                    onChange={(e) => patch({ sellColor: e.target.value })}
                    className="h-6 w-8 cursor-pointer rounded border border-white/15 bg-transparent"
                  />
                </label>
              </div>
            }
          />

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
            labelId={`${id}-max-r`}
            label={`Max bubble radius (${value.maxRadiusPx}px)`}
            control={
              <input
                type="range"
                aria-labelledby={`${id}-max-r`}
                min={12}
                max={48}
                step={1}
                value={value.maxRadiusPx}
                onChange={(e) =>
                  patch({
                    maxRadiusPx: Number(e.target.value),
                    minRadiusPx: Math.min(value.minRadiusPx, Math.max(4, Number(e.target.value) - 4)),
                  })
                }
                className="w-40 accent-[#2962ff]"
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-max-vis`}
            label={`Max visible bubbles (${value.maxVisibleBubbles})`}
            control={
              <input
                type="range"
                aria-labelledby={`${id}-max-vis`}
                min={20}
                max={300}
                step={10}
                value={value.maxVisibleBubbles}
                onChange={(e) => patch({ maxVisibleBubbles: Number(e.target.value) })}
                className="w-40 accent-[#2962ff]"
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-show-labels`}
            label="Show size labels inside bubbles"
            control={
              <UiSwitch
                aria-labelledby={`${id}-show-labels`}
                checked={value.showLabels}
                onCheckedChange={(checked) => patch({ showLabels: checked })}
              />
            }
          />

          {value.showLabels && (
            <UiSettingRow
              labelId={`${id}-label-unit`}
              label="Label units"
              control={
                <UiSelect
                  aria-labelledby={`${id}-label-unit`}
                  value={value.labelUnit}
                  onChange={(e) => patch({ labelUnit: e.target.value as TradeBubbleLabelUnit })}
                  className="w-[210px]"
                >
                  {LABEL_UNIT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </UiSelect>
              }
            />
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--app-border,#2a2e39)] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <UiButton
              variant="ghost"
              size="sm"
              onClick={() => onChange({ ...DEFAULT_TRADE_BUBBLES_SETTINGS })}
            >
              Reset defaults
            </UiButton>
            {onClearHistory && (
              <UiButton variant="ghost" size="sm" onClick={onClearHistory}>
                Clear prints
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
