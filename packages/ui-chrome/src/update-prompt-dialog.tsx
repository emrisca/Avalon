import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { UiButton } from "./primitives";
import { useDraggableDialog } from "./draggable-dialog";
import {
  formatReleaseDate,
  formatUpdateBytes,
  type AppUpdateController,
} from "./app-updates";

export interface UpdatePromptDialogProps {
  updates: AppUpdateController;
}

export function UpdatePromptDialog({ updates }: UpdatePromptDialogProps) {
  const { available, status, progress, error, currentVersion, promptOpen, onPromptOpenChange } =
    updates;
  const dialogDrag = useDraggableDialog(promptOpen && Boolean(available));

  if (!available) return null;

  const isInstalling =
    status === "downloading" || status === "installing" || status === "restarting";
  const publishedLabel = formatReleaseDate(available.publishedAt);
  const pct = progress?.percent ?? null;

  return (
    <Dialog
      open={promptOpen}
      onOpenChange={(nextOpen) => {
        if (isInstalling && !nextOpen) return;
        onPromptOpenChange(nextOpen);
      }}
    >
      <DialogBackdrop className="fixed inset-0 z-[70] bg-transparent" />
      <DialogContent
        aria-label="Update available"
        style={dialogDrag.dialogStyle}
        className="fixed left-1/2 top-1/2 z-[70] flex w-[460px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#14171f)] text-[var(--app-text,#d1d4dc)] shadow-[0_24px_64px_rgba(0,0,0,0.65)]"
      >
        {/* Header (drag handle) */}
        <div
          {...dialogDrag.dragHandleProps}
          className="flex items-start justify-between gap-3 border-b border-[var(--app-border,#23262f)] px-5 py-4"
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/12 text-emerald-500">
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                className="h-[18px] w-[18px]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <path d="M10 3.5v8.5m0 0-3.25-3.25M10 12l3.25-3.25" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 13.75v1.5a1.25 1.25 0 0 0 1.25 1.25h9.5A1.25 1.25 0 0 0 16 15.25v-1.5" strokeLinecap="round" />
              </svg>
            </div>
            <div>
              <DialogTitle className="text-[15px] font-semibold tracking-tight text-[var(--app-text-strong,#f4f4f5)]">
                Update Available
              </DialogTitle>
              <DialogDescription className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--app-muted,#9ca3af)]">
                <span className="font-mono text-[11px]">v{currentVersion}</span>
                <span aria-hidden="true">→</span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-500">
                  v{available.version}
                </span>
                {publishedLabel && (
                  <span className="text-[11px] text-[var(--app-muted,#9ca3af)]">
                    · {publishedLabel}
                  </span>
                )}
              </DialogDescription>
            </div>
          </div>

          {!isInstalling && (
            <DialogClose
              aria-label="Close update prompt"
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--app-muted,#9ca3af)] hover:bg-[var(--app-hover-bg,#222631)] hover:text-[var(--app-text-strong,#ffffff)] focus-visible:outline-2 focus-visible:outline-[var(--app-accent,#ffffff)]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <path d="M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5" strokeLinecap="round" />
              </svg>
            </DialogClose>
          )}
        </div>

        {/* Body */}
        <div className="space-y-3.5 px-5 py-4">
          <div className="rounded-lg border border-[var(--app-border,#23262f)] bg-[var(--app-panel-bg,#0f1117)] p-3.5">
            <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--app-muted,#9ca3af)]">
              What&apos;s New
            </div>
            <div className="max-h-48 overflow-y-auto whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--app-text,#d1d4dc)]">
              {available.releaseNotes?.trim() ||
                `Allegedly v${available.version} is ready to install with the latest improvements and fixes.`}
            </div>
          </div>

          {isInstalling && (
            <div
              role="status"
              aria-live="polite"
              className="space-y-2 rounded-lg border border-[var(--app-border,#23262f)] bg-[var(--app-panel-bg,#0f1117)] p-3"
            >
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-medium text-[var(--app-text-strong,#f4f4f5)]">
                  {progress?.message ||
                    (status === "restarting"
                      ? `Restarting into v${available.version}…`
                      : status === "installing"
                        ? `Installing v${available.version}…`
                        : `Downloading v${available.version}…`)}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--app-muted,#9ca3af)]">
                  {pct !== null
                    ? `${pct}%`
                    : progress && progress.downloadedBytes > 0
                      ? formatUpdateBytes(progress.downloadedBytes)
                      : "Working…"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--app-border,#252830)]">
                <div
                  className={
                    pct !== null
                      ? "h-full rounded-full bg-emerald-500 transition-[width] duration-150"
                      : "h-full w-2/5 animate-pulse rounded-full bg-emerald-500"
                  }
                  style={pct !== null ? { width: `${Math.max(4, Math.min(100, pct))}%` } : undefined}
                />
              </div>
              {progress && progress.downloadedBytes > 0 && progress.totalBytes && (
                <div className="text-[11px] tabular-nums text-[var(--app-muted,#9ca3af)]">
                  {formatUpdateBytes(progress.downloadedBytes)} / {formatUpdateBytes(progress.totalBytes)}
                </div>
              )}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-[var(--app-destructive-border,#47252c)] bg-[var(--app-destructive-bg,#2a151a)] px-3 py-2 text-[12px] text-[var(--app-destructive-text,#f27983)]"
            >
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--app-border,#23262f)] px-5 py-3.5">
          <UiButton
            variant="ghost"
            size="sm"
            disabled={isInstalling}
            onClick={() => {
              updates.onSkipVersion(available.version);
              onPromptOpenChange(false);
            }}
          >
            Skip This Version
          </UiButton>

          <div className="flex items-center gap-2">
            <UiButton
              variant="outline"
              size="sm"
              disabled={isInstalling}
              onClick={() => onPromptOpenChange(false)}
            >
              Later
            </UiButton>
            <UiButton
              variant="default"
              size="sm"
              disabled={isInstalling}
              onClick={() => {
                void updates.onInstallUpdate();
              }}
            >
              {status === "restarting"
                ? "Restarting…"
                : status === "installing"
                  ? "Installing…"
                  : status === "downloading"
                    ? "Downloading…"
                    : "Update & Restart"}
            </UiButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
