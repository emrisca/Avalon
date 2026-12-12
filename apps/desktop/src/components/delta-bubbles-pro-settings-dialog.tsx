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
  DEFAULT_DELTA_BUBBLES_PRO_SETTINGS,
  DELTA_BUBBLES_PRO_PRESETS,
  type DeltaBubblesProSettings,
} from "../render/delta-bubbles-pro";

export interface DeltaBubblesProSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: DeltaBubblesProSettings;
  onChange: (next: DeltaBubblesProSettings) => void;
}

export function DeltaBubblesProSettingsDialog({
  open,
  onOpenChange,
  value,
  onChange,
}: DeltaBubblesProSettingsDialogProps) {
  const id = useId();
  const dialogDrag = useDraggableDialog(open);
  const [tab, setTab] = useState<string>("bubbles");

  const patch = (partial: Partial<DeltaBubblesProSettings>) => {
    onChange({ ...value, ...partial });
  };

  const tabCls =
    "h-7 rounded-md px-2.5 text-[11px] font-medium text-[#8b8f9c] transition-colors hover:text-[#f0f3fa] data-[active]:bg-white/[0.08] data-[active]:text-[#f0f3fa]";

  return (
    <Dialog open={open} onOpenChange={onOpenChange} closeOnOutsidePress={false}>
      <DialogBackdrop className="fixed inset-0 z-50 bg-transparent" />
      <DialogContent
        style={dialogDrag.dialogStyle}
        className="fixed left-1/2 top-1/2 z-50 flex w-[min(470px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] text-[var(--app-text,#d1d4dc)] shadow-[0_20px_56px_rgba(0,0,0,0.68)]"
      >
        <header
          {...dialogDrag.dragHandleProps}
          className="flex items-center justify-between border-b border-[var(--app-border,#2a2e39)] px-4 py-3"
        >
          <div>
            <DialogTitle className="text-[14px] font-semibold text-[var(--app-text-strong,#f0f3fa)]">
              Delta Bubbles Pro
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11px] text-[#868c9b]">
              Busiest-price delta bubbles, trapped-trader markers, reaction zones, and delta pane.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close Delta Bubbles Pro settings" render={<UiButton variant="ghost" />}>
            ×
          </DialogClose>
        </header>

        <Tabs value={tab} onValueChange={(v) => { if (v) setTab(v); }} className="flex flex-col">
          <div className="border-b border-[var(--app-border,#2a2e39)] px-4 py-2">
            <TabsList className="flex items-center gap-1">
              <TabsTab value="bubbles" className={tabCls}>Bubbles</TabsTab>
              <TabsTab value="markers" className={tabCls}>Markers</TabsTab>
              <TabsTab value="zones" className={tabCls}>Zones & Pane</TabsTab>
            </TabsList>
          </div>

          <div className="max-h-[60vh] overflow-y-auto px-4 py-3.5 text-[12px]">
            <TabsPanel value="bubbles" className="space-y-3">
              <UiSettingRow
                labelId={`${id}-preset`}
                label="Quick preset"
                control={
                  <UiSelect
                    aria-labelledby={`${id}-preset`}
                    defaultValue=""
                    onChange={(e) => {
                      const preset = DELTA_BUBBLES_PRO_PRESETS[e.target.value];
                      if (preset) patch(preset);
                    }}
                    className="w-[175px]"
                  >
                    <option value="">Select preset…</option>
                    <option value="auto">Adaptive / Default</option>
                    <option value="btc_1m">BTC 1m</option>
                    <option value="btc_5m">BTC 5m</option>
                    <option value="btc_15m">BTC 15m</option>
                    <option value="btc_1h">BTC 1h</option>
                  </UiSelect>
                }
              />

              <UiSettingRow
                labelId={`${id}-steps`}
                label="Price steps per row (0 = Auto)"
                control={
                  <UiInput
                    aria-labelledby={`${id}-steps`}
                    type="number"
                    min={0}
                    max={500}
                    value={String(value.priceStepsPerRow)}
                    onChange={(e) => patch({ priceStepsPerRow: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-[110px]"
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-thresh`}
                label="Bubble delta threshold"
                control={
                  <UiInput
                    aria-labelledby={`${id}-thresh`}
                    type="number"
                    min={0}
                    step="any"
                    value={String(value.bubbleThreshold)}
                    onChange={(e) => patch({ bubbleThreshold: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-[110px]"
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-hide-no-marker`}
                label="Hide bubbles without a marker"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-hide-no-marker`}
                    checked={value.hideBubblesWithoutMarker}
                    onCheckedChange={(checked) => patch({ hideBubblesWithoutMarker: checked })}
                  />
                }
              />
            </TabsPanel>

            <TabsPanel value="markers" className="space-y-3">
              <UiSettingRow
                labelId={`${id}-show-markers`}
                label="Closed-bar Long / Short markers"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-show-markers`}
                    checked={value.showMarkersOnChart}
                    onCheckedChange={(checked) => patch({ showMarkersOnChart: checked })}
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-trapped-on`}
                label="Require trapped wick volume"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-trapped-on`}
                    checked={value.useTrappedCondition}
                    onCheckedChange={(checked) => patch({ useTrappedCondition: checked })}
                  />
                }
              />

              {value.useTrappedCondition && (
                <UiSettingRow
                  labelId={`${id}-trapped-val`}
                  label="Trapped wick threshold"
                  control={
                    <UiInput
                      aria-labelledby={`${id}-trapped-val`}
                      type="number"
                      min={0}
                      step="any"
                      value={String(value.trappedThreshold)}
                      onChange={(e) => patch({ trappedThreshold: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-[110px]"
                    />
                  }
                />
              )}

              <UiSettingRow
                labelId={`${id}-vd-on`}
                label="Require bar volume delta"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-vd-on`}
                    checked={value.useVolumeDeltaCondition}
                    onCheckedChange={(checked) => patch({ useVolumeDeltaCondition: checked })}
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-vd-val`}
                label="Volume delta threshold"
                control={
                  <UiInput
                    aria-labelledby={`${id}-vd-val`}
                    type="number"
                    min={0}
                    step="any"
                    value={String(value.volumeDeltaThreshold)}
                    onChange={(e) => patch({ volumeDeltaThreshold: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-[110px]"
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-wick-on`}
                label="Wick share filter (%)"
                control={
                  <div className="flex items-center gap-2">
                    <UiSwitch
                      aria-labelledby={`${id}-wick-on`}
                      checked={value.wickFilterEnabled}
                      onCheckedChange={(checked) => patch({ wickFilterEnabled: checked })}
                    />
                    {value.wickFilterEnabled && (
                      <UiInput
                        type="number"
                        min={5}
                        max={90}
                        value={String(value.wickSharePct)}
                        onChange={(e) =>
                          patch({ wickSharePct: Math.max(5, Math.min(90, Number(e.target.value) || 35)) })
                        }
                        className="w-[70px]"
                      />
                    )}
                  </div>
                }
              />

              <UiSettingRow
                labelId={`${id}-div`}
                label="Delta divergence glow"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-div`}
                    checked={value.deltaDivergences}
                    onCheckedChange={(checked) => patch({ deltaDivergences: checked })}
                  />
                }
              />

              <UiSettingRow
                labelId={`${id}-recaps`}
                label="Marker recaps (D / T)"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-recaps`}
                    checked={value.showMarkerRecaps}
                    onCheckedChange={(checked) => patch({ showMarkerRecaps: checked })}
                  />
                }
              />
            </TabsPanel>

            <TabsPanel value="zones" className="space-y-3">
              <UiSettingRow
                labelId={`${id}-zones`}
                label="Show Reaction Zones"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-zones`}
                    checked={value.showReactionZones}
                    onCheckedChange={(checked) => patch({ showReactionZones: checked })}
                  />
                }
              />

              {value.showReactionZones && (
                <>
                  <UiSettingRow
                    labelId={`${id}-zmin`}
                    label="Min row delta"
                    control={
                      <UiInput
                        aria-labelledby={`${id}-zmin`}
                        type="number"
                        min={0}
                        step="any"
                        value={String(value.reactionMinRowDelta)}
                        onChange={(e) => patch({ reactionMinRowDelta: Math.max(0, Number(e.target.value) || 0) })}
                        className="w-[110px]"
                      />
                    }
                  />
                  <UiSettingRow
                    labelId={`${id}-zmult`}
                    label="Relative multiplier (× avg row)"
                    control={
                      <UiInput
                        aria-labelledby={`${id}-zmult`}
                        type="number"
                        min={1}
                        max={10}
                        step="0.5"
                        value={String(value.reactionRelativeMultiplier)}
                        onChange={(e) =>
                          patch({ reactionRelativeMultiplier: Math.max(1, Number(e.target.value) || 2.5) })
                        }
                        className="w-[110px]"
                      />
                    }
                  />
                  <UiSettingRow
                    labelId={`${id}-zretest`}
                    label="Min retest bars"
                    control={
                      <UiInput
                        aria-labelledby={`${id}-zretest`}
                        type="number"
                        min={1}
                        max={20}
                        value={String(value.reactionMinRetestBars)}
                        onChange={(e) =>
                          patch({ reactionMinRetestBars: Math.max(1, Number(e.target.value) || 3) })
                        }
                        className="w-[110px]"
                      />
                    }
                  />
                </>
              )}

              <UiSettingRow
                labelId={`${id}-pane`}
                label="Show Volume Delta strip"
                control={
                  <UiSwitch
                    aria-labelledby={`${id}-pane`}
                    checked={value.showDeltaPane}
                    onCheckedChange={(checked) => patch({ showDeltaPane: checked })}
                  />
                }
              />
            </TabsPanel>
          </div>
        </Tabs>

        <footer className="flex items-center justify-between border-t border-[var(--app-border,#2a2e39)] px-4 py-2.5">
          <UiButton
            variant="ghost"
            onClick={() => onChange({ ...DEFAULT_DELTA_BUBBLES_PRO_SETTINGS })}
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
