import { useId, useState } from "react";
import {
  UiButton,
  UiInput,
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
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import {
  DEFAULT_FOOTPRINT_PRO_SETTINGS,
  type FootprintDisplayMode,
  type FootprintExtremeHighlight,
  type FootprintImbalanceMethod,
  type FootprintProSettings,
  type FootprintStatsPosition,
  type FootprintUnit,
} from "../render/footprint-pro";

export interface FootprintSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: FootprintProSettings;
  onChange: (next: FootprintProSettings) => void;
}

const DISPLAY_MODE_OPTIONS: ReadonlyArray<{ value: FootprintDisplayMode; label: string }> = [
  { value: "split", label: "Split (Bid × Ask)" },
  { value: "delta", label: "Delta" },
  { value: "total", label: "Total Volume" },
  { value: "cluster", label: "Cluster Grid" },
  { value: "imbalance_only", label: "Imbalance Only" },
  { value: "ladder", label: "Ladder (Leading Side)" },
];

const TICKS_PER_BAR_OPTIONS = [
  { value: "0", label: "Auto (Readable ~15px)" },
  { value: "1", label: "1 tick" },
  { value: "2", label: "2 ticks" },
  { value: "5", label: "5 ticks" },
  { value: "10", label: "10 ticks" },
  { value: "15", label: "15 ticks" },
  { value: "25", label: "25 ticks" },
  { value: "50", label: "50 ticks" },
  { value: "100", label: "100 ticks" },
];

const RATIO_OPTIONS = [
  { value: "2", label: "200% (2×)" },
  { value: "3", label: "300% (3× Default)" },
  { value: "4", label: "400% (4×)" },
  { value: "5", label: "500% (5×)" },
];

const STACKED_MIN_OPTIONS = [
  { value: "2", label: "2 consecutive rows" },
  { value: "3", label: "3 consecutive rows (Default)" },
  { value: "4", label: "4 consecutive rows" },
  { value: "5", label: "5 consecutive rows" },
];

export function FootprintSettingsDialog({
  open,
  onOpenChange,
  value,
  onChange,
}: FootprintSettingsDialogProps) {
  const id = useId();
  const dialogDrag = useDraggableDialog(open);
  const [tab, setTab] = useState<string>("general");

  const patch = (partial: Partial<FootprintProSettings>) => {
    onChange({ ...value, ...partial });
  };

  const tabCls =
    "h-7 rounded-md px-2.5 text-[11px] font-medium text-[#8b8f9c] transition-colors hover:text-[#f0f3fa] data-[active]:bg-white/[0.08] data-[active]:text-[#f0f3fa]";

  return (
    <Dialog open={open} onOpenChange={onOpenChange} closeOnOutsidePress={false}>
      <DialogBackdrop className="fixed inset-0 z-50 bg-transparent" />
      <DialogContent
        style={dialogDrag.dialogStyle}
        className="fixed left-1/2 top-1/2 z-50 flex w-[min(480px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] text-[var(--app-text,#d1d4dc)] shadow-[0_20px_56px_rgba(0,0,0,0.68)]"
      >
        <header
          {...dialogDrag.dragHandleProps}
          className="flex items-center justify-between border-b border-[var(--app-border,#2a2e39)] px-4 py-3"
        >
          <div>
            <DialogTitle className="text-[14px] font-semibold text-[var(--app-text-strong,#f0f3fa)]">
              Volume Footprint Settings
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11px] text-[#868c9b]">
              Display modes, row grouping, POC / Value Area, diagonal imbalances, and stats rows.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close footprint settings" render={<UiButton variant="ghost" />}>
            ×
          </DialogClose>
        </header>

        <Tabs value={tab} onValueChange={(v) => { if (v) setTab(v); }} className="flex flex-col">
          <div className="border-b border-[var(--app-border,#2a2e39)] px-4 py-2">
            <TabsList className="flex items-center gap-1">
              <TabsTab value="general" className={tabCls}>General</TabsTab>
              <TabsTab value="profile" className={tabCls}>Profile</TabsTab>
              <TabsTab value="imbalance" className={tabCls}>Imbalance</TabsTab>
              <TabsTab value="stats" className={tabCls}>Stats</TabsTab>
            </TabsList>
          </div>

          <div className="max-h-[60vh] overflow-y-auto px-4 py-3.5 text-[12px]">
            <TabsPanel value="general" className="space-y-3">
              <UiSettingRow
                labelId={`${id}-mode`}
                label="Display mode"
                control={
                  <UiSelect
                    aria-labelledby={`${id}-mode`}
                    value={value.displayMode}
                    onChange={(e) => patch({ displayMode: e.target.value as FootprintDisplayMode })}
                    className="w-[190px]"
                  >
                    {DISPLAY_MODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </UiSelect>
                }
              />

              <UiSettingRow
                labelId={`${id}-unit`}
                label="Volume unit"
                control={
                  <UiSelect
                    aria-labelledby={`${id}-unit`}
                    value={value.unit}
                    onChange={(e) => patch({ unit: e.target.value as FootprintUnit })}
                    className="w-[190px]"
                  >
                    <option value="coin">Coin / Contracts</option>
                    <option value="usd">Notional (USD)</option>
                  </UiSelect>
                }
              />

              <UiSettingRow
                labelId={`${id}-ticks`}
                label="Ticks per bar (row size)"
                control={
                  <UiSelect
                    aria-labelledby={`${id}-ticks`}
                    value={String(value.ticksPerBar)}
                    onChange={(e) => patch({ ticksPerBar: Number(e.target.value) || 0 })}
                    className="w-[190px]"
                  >
                    {TICKS_PER_BAR_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </UiSelect>
                }
              />

              <UiSettingRow
                labelId={`${id}-cell-nums`}
                label="Show cell numbers when zoomed in"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-cell-nums`}
                    checked={value.showCellNumbers}
                    onCheckedChange={(checked) => patch({ showCellNumbers: checked })}
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-hide-zeros`}
                label="Hide zero prints"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-hide-zeros`}
                    checked={value.hideZeros}
                    onCheckedChange={(checked) => patch({ hideZeros: checked })}
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-big-only`}
                label="Big trades only filter"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-big-only`}
                    checked={value.bigTradesOnly}
                    onCheckedChange={(checked) => patch({ bigTradesOnly: checked })}
                  />
                }
              />

              {value.bigTradesOnly && (
                <UiSettingRow
                  labelId={`${id}-min-cell`}
                  label={`Min cell volume (${value.unit === "usd" ? "USD" : "Coin"})`}
                  control={
                    <UiInput
                      aria-labelledby={`${id}-min-cell`}
                      type="number"
                      min={0}
                      step="any"
                      value={String(value.minCellVolume)}
                      onChange={(e) => patch({ minCellVolume: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-[120px]"
                    />
                  }
                />
              )}
            </TabsPanel>

            <TabsPanel value="profile" className="space-y-3">
              <UiSettingRow
                labelId={`${id}-poc`}
                label="Point of Control (POC) box"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-poc`}
                    checked={value.showPoc}
                    onCheckedChange={(checked) => patch({ showPoc: checked })}
                  />
                }
              />

              {value.showPoc && (
                <>
                  <UiSettingRow
                    labelId={`${id}-poc-thick`}
                    label="POC box thickness"
                    control={
                      <UiSelect
                        aria-labelledby={`${id}-poc-thick`}
                        value={String(value.pocThickness)}
                        onChange={(e) => patch({ pocThickness: Number(e.target.value) || 1 })}
                        className="w-[140px]"
                      >
                        <option value="1">1 px</option>
                        <option value="2">2 px</option>
                        <option value="3">3 px</option>
                      </UiSelect>
                    }
                  />
                  <UiSettingRow
                    labelId={`${id}-naked-poc`}
                    label="Naked POC extension"
                    control={
                      <UiSwitch
                        aria-labelledby={`${id}-naked-poc`}
                        checked={value.nakedPocExtension}
                        onCheckedChange={(checked) => patch({ nakedPocExtension: checked })}
                      />
                    }
                  />
                </>
              )}

              <UiSettingRow
                labelId={`${id}-va`}
                label="Value Area (VAH / VAL)"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-va`}
                    checked={value.showValueArea}
                    onCheckedChange={(checked) => patch({ showValueArea: checked })}
                  />
                }
              />

              {value.showValueArea && (
                <>
                  <UiSettingRow
                    labelId={`${id}-va-pct`}
                    label="Value Area %"
                    control={
                      <UiInput
                        aria-labelledby={`${id}-va-pct`}
                        type="number"
                        min={50}
                        max={95}
                        value={String(value.valueAreaPct)}
                        onChange={(e) =>
                          patch({ valueAreaPct: Math.max(50, Math.min(95, Number(e.target.value) || 70)) })
                        }
                        className="w-[90px]"
                      />
                    }
                  />
                  <UiSettingRow
                    labelId={`${id}-va-band`}
                    label="Shade Value Area band"
                    control={
                      <UiSwitch
                        aria-labelledby={`${id}-va-band`}
                        checked={value.showVaBand}
                        onCheckedChange={(checked) => patch({ showVaBand: checked })}
                      />
                    }
                  />
                  <UiSettingRow
                    labelId={`${id}-naked-va`}
                    label="Naked VAH / VAL extension"
                    control={
                      <UiSwitch
                        aria-labelledby={`${id}-naked-va`}
                        checked={value.nakedVaExtension}
                        onCheckedChange={(checked) => patch({ nakedVaExtension: checked })}
                      />
                    }
                  />
                </>
              )}

              <UiSettingRow
                labelId={`${id}-ua`}
                label="Unfinished auctions (UA rays)"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-ua`}
                    checked={value.showUnfinishedAuctions}
                    onCheckedChange={(checked) => patch({ showUnfinishedAuctions: checked })}
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-extremes`}
                label="Highlight largest & smallest row"
                control={
                  <UiSelect
                    aria-labelledby={`${id}-extremes`}
                    value={value.highlightExtremes}
                    onChange={(e) => patch({ highlightExtremes: e.target.value as FootprintExtremeHighlight })}
                    className="w-[160px]"
                  >
                    <option value="off">Off</option>
                    <option value="volume">By Volume</option>
                    <option value="delta">By Delta</option>
                  </UiSelect>
                }
              />
            </TabsPanel>

            <TabsPanel value="imbalance" className="space-y-3">
              <UiSettingRow
                labelId={`${id}-method`}
                label="Comparison method"
                control={
                  <UiSelect
                    aria-labelledby={`${id}-method`}
                    value={value.imbalanceMethod}
                    onChange={(e) => patch({ imbalanceMethod: e.target.value as FootprintImbalanceMethod })}
                    className="w-[190px]"
                  >
                    <option value="diagonal">Diagonal (Default)</option>
                    <option value="horizontal">Horizontal (Same row)</option>
                  </UiSelect>
                }
              />

              <UiSettingRow
                labelId={`${id}-ratio`}
                label="Imbalance ratio"
                control={
                  <UiSelect
                    aria-labelledby={`${id}-ratio`}
                    value={String(value.imbalanceRatio)}
                    onChange={(e) => patch({ imbalanceRatio: Number(e.target.value) || 3 })}
                    className="w-[190px]"
                  >
                    {RATIO_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </UiSelect>
                }
              />

              <UiSettingRow
                labelId={`${id}-skip-zero`}
                label="Skip zero values"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-skip-zero`}
                    checked={value.skipZeroValues}
                    onCheckedChange={(checked) => patch({ skipZeroValues: checked })}
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-min-vol`}
                label="Minimum imbalance volume"
                control={
                  <UiInput
                    aria-labelledby={`${id}-min-vol`}
                    type="number"
                    min={0}
                    step="any"
                    value={String(value.imbalanceMinVolume)}
                    onChange={(e) => patch({ imbalanceMinVolume: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-[120px]"
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-stacked`}
                label="Show stacked imbalance zones"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-stacked`}
                    checked={value.showStackedImbalances}
                    onCheckedChange={(checked) => patch({ showStackedImbalances: checked })}
                  />
                }
              />

              {value.showStackedImbalances && (
                <>
                  <UiSettingRow
                    labelId={`${id}-stacked-min`}
                    label="Stacked imbalance minimum"
                    control={
                      <UiSelect
                        aria-labelledby={`${id}-stacked-min`}
                        value={String(value.stackedMinCount)}
                        onChange={(e) => patch({ stackedMinCount: Number(e.target.value) || 3 })}
                        className="w-[190px]"
                      >
                        {STACKED_MIN_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </UiSelect>
                    }
                  />
                  <UiSettingRow
                    labelId={`${id}-extend`}
                    label="Extend naked zones until tested"
                    control={
                      <UiSwitch
                        aria-labelledby={`${id}-extend`}
                        checked={value.extendStackedZones}
                        onCheckedChange={(checked) => patch({ extendStackedZones: checked })}
                      />
                    }
                  />
                </>
              )}
            </TabsPanel>

            <TabsPanel value="stats" className="space-y-3">
              <UiSettingRow
                labelId={`${id}-delta-table`}
                label="Show per-bar stats table"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-delta-table`}
                    checked={value.showDeltaTable}
                    onCheckedChange={(checked) => patch({ showDeltaTable: checked })}
                  />
                }
              />

              {value.showDeltaTable && (
                <>
                  <UiSettingRow
                    labelId={`${id}-stats-pos`}
                    label="Stats table position"
                    control={
                      <UiSelect
                        aria-labelledby={`${id}-stats-pos`}
                        value={value.statsPosition}
                        onChange={(e) => patch({ statsPosition: e.target.value as FootprintStatsPosition })}
                        className="w-[160px]"
                      >
                        <option value="bottom">Bottom</option>
                        <option value="top">Top</option>
                      </UiSelect>
                    }
                  />
                  <UiSettingRow
                    labelId={`${id}-buy-sell-stats`}
                    label="Include Buy, Sell & Delta % rows"
                    control={
                      <UiSwitch
                        aria-labelledby={`${id}-buy-sell-stats`}
                        checked={value.showBuySellStats}
                        onCheckedChange={(checked) => patch({ showBuySellStats: checked })}
                      />
                    }
                  />
                </>
              )}
            </TabsPanel>
          </div>
        </Tabs>

        <footer className="flex items-center justify-between border-t border-[var(--app-border,#2a2e39)] px-4 py-2.5">
          <UiButton
            variant="ghost"
            onClick={() => onChange({ ...DEFAULT_FOOTPRINT_PRO_SETTINGS })}
          >
            Reset Defaults
          </UiButton>
          <UiButton variant="secondary" onClick={() => onOpenChange(false)}>
            Done
          </UiButton>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
