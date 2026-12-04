import { useId } from "react";
import {
  UiButton,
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
  DEFAULT_FOOTPRINT_PRO_SETTINGS,
  type FootprintProSettings,
} from "../render/footprint-pro";

export interface FootprintSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: FootprintProSettings;
  onChange: (next: FootprintProSettings) => void;
}

const RATIO_OPTIONS = [
  { value: "2", label: "200% (2×)" },
  { value: "3", label: "300% (3× Default)" },
  { value: "4", label: "400% (4×)" },
  { value: "5", label: "500% (5×)" },
];

const STACKED_MIN_OPTIONS = [
  { value: "2", label: "2 consecutive ticks" },
  { value: "3", label: "3 consecutive ticks (Default)" },
  { value: "4", label: "4 consecutive ticks" },
  { value: "5", label: "5 consecutive ticks" },
];

export function FootprintSettingsDialog({
  open,
  onOpenChange,
  value,
  onChange,
}: FootprintSettingsDialogProps) {
  const id = useId();
  const dialogDrag = useDraggableDialog(open);

  const patch = (partial: Partial<FootprintProSettings>) => {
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
              Footprint Pro Settings
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11px] text-[#868c9b]">
              Diagonal stacked imbalances, unfinished auctions, and per-bar Delta / CVD table.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close footprint settings" render={<UiButton variant="ghost" />}>
            ×
          </DialogClose>
        </header>

        <div className="space-y-3.5 px-4 py-3.5 text-[12px]">
          <UiSettingRow
            labelId={`${id}-ratio`}
            label="Diagonal imbalance ratio"
            control={
              <UiSelect
                aria-labelledby={`${id}-ratio`}
                value={String(value.imbalanceRatio)}
                onChange={(e) => patch({ imbalanceRatio: Number(e.target.value) || 3 })}
                className="w-[190px]"
              >
                {RATIO_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
            }
          />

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
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </UiSelect>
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
          )}

          <UiSettingRow
            labelId={`${id}-ua`}
            label="Show unfinished auctions (UA)"
            control={
              <UiSwitch
                aria-labelledby={`${id}-ua`}
                checked={value.showUnfinishedAuctions}
                onCheckedChange={(checked) => patch({ showUnfinishedAuctions: checked })}
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-delta-table`}
            label="Show bottom Delta / MaxΔ / MinΔ / CVD table"
            control={
              <UiSwitch
                aria-labelledby={`${id}-delta-table`}
                checked={value.showDeltaTable}
                onCheckedChange={(checked) => patch({ showDeltaTable: checked })}
              />
            }
          />

          <UiSettingRow
            labelId={`${id}-cell-nums`}
            label="Show Bid × Ask cell numbers when zoomed in"
            control={
              <UiSwitch
                aria-labelledby={`${id}-cell-nums`}
                checked={value.showCellNumbers}
                onCheckedChange={(checked) => patch({ showCellNumbers: checked })}
              />
            }
          />
        </div>

        <div className="flex items-center justify-between border-t border-[var(--app-border,#2a2e39)] px-4 py-2.5">
          <UiButton
            variant="ghost"
            size="sm"
            onClick={() => onChange({ ...DEFAULT_FOOTPRINT_PRO_SETTINGS })}
          >
            Reset defaults
          </UiButton>
          <UiButton variant="default" size="sm" onClick={() => onOpenChange(false)}>
            Done
          </UiButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
