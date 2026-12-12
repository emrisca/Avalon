import { useEffect, useRef, useState } from "react";
import { UiButton, UiInput } from "@avalon/ui-chrome";
import {
  exportWorkspaceJson,
  parseImportedWorkspaceJson,
  type AvalonWorkspace,
} from "../workspaces/workspace-store";

export interface WorkspaceSwitcherProps {
  workspaces: readonly AvalonWorkspace[];
  activeId: string;
  onSelect: (id: string) => void;
  onCreate: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  onImport: (ws: AvalonWorkspace) => void;
}

export function WorkspaceSwitcher({
  workspaces,
  activeId,
  onSelect,
  onCreate,
  onRename,
  onDuplicate,
  onDelete,
  onImport,
}: WorkspaceSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const hostRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const active = workspaces.find((w) => w.id === activeId) ?? workspaces[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!hostRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setEditingId(null);
        setCreating(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const handleExport = (ws: AvalonWorkspace) => {
    const json = exportWorkspaceJson(ws);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ws.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "workspace"}.avalon.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div ref={hostRef} className="relative">
      <UiButton
        variant="ghost"
        size="xs"
        aria-label="Workspaces"
        aria-expanded={open}
        title="Switch, duplicate, rename, or export auto-saved workspaces"
        onClick={() => setOpen((v) => !v)}
        className="flex h-7 items-center gap-1.5 px-2 text-[11px] font-medium"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="h-3.5 w-3.5 opacity-80"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
        >
          <rect x="2" y="2.5" width="5" height="5" rx="1" />
          <rect x="9" y="2.5" width="5" height="5" rx="1" />
          <rect x="2" y="9" width="5" height="4.5" rx="1" />
          <rect x="9" y="9" width="5" height="4.5" rx="1" />
        </svg>
        <span className="max-w-[110px] truncate">{active?.name ?? "Workspace"}</span>
      </UiButton>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          void file.text().then((txt) => {
            const parsed = parseImportedWorkspaceJson(txt);
            if (parsed) {
              onImport(parsed);
              setOpen(false);
            }
          });
          e.target.value = "";
        }}
      />

      {open && (
        <div
          role="dialog"
          aria-label="Workspaces menu"
          className="absolute right-0 top-full z-50 mt-1 w-72 rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] p-2 text-xs text-[var(--app-text,#d1d4dc)] shadow-2xl"
        >
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--app-muted,#787b86)]">
              Workspaces · Auto-Saved
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="rounded px-1.5 py-0.5 text-[10px] text-[var(--app-muted,#868c9b)] hover:bg-white/[0.06] hover:text-[var(--app-text-strong,#f4f4f5)]"
                title="Import workspace JSON"
              >
                Import
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreating(true);
                  setNewName(`Desk ${workspaces.length + 1}`);
                }}
                className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-[var(--app-text-strong,#f4f4f5)] hover:bg-white/[0.14]"
              >
                + New
              </button>
            </div>
          </div>

          {creating && (
            <form
              className="mb-2 flex items-center gap-1 px-1"
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = newName.trim();
                if (trimmed) {
                  onCreate(trimmed);
                  setCreating(false);
                  setOpen(false);
                }
              }}
            >
              <UiInput
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Workspace name…"
                className="h-7 flex-1 text-[11px]"
              />
              <UiButton type="submit" size="xs" variant="secondary">
                Add
              </UiButton>
            </form>
          )}

          <div className="max-h-60 space-y-0.5 overflow-y-auto">
            {workspaces.map((ws) => {
              const isActive = ws.id === activeId;
              const isEditing = editingId === ws.id;
              return (
                <div
                  key={ws.id}
                  className={`group flex items-center justify-between gap-1 rounded-md px-2 py-1.5 transition-colors ${
                    isActive
                      ? "bg-[var(--app-active-bg,#262933)] text-[var(--app-text-strong,#f4f4f5)]"
                      : "hover:bg-[var(--app-hover-bg,#1f222a)]"
                  }`}
                >
                  {isEditing ? (
                    <form
                      className="flex flex-1 items-center gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = draftName.trim();
                        if (trimmed) onRename(ws.id, trimmed);
                        setEditingId(null);
                      }}
                    >
                      <UiInput
                        autoFocus
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onBlur={() => setEditingId(null)}
                        className="h-6 flex-1 text-[11px]"
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onSelect(ws.id);
                        setOpen(false);
                      }}
                      onDoubleClick={() => {
                        setEditingId(ws.id);
                        setDraftName(ws.name);
                      }}
                      className="flex min-w-0 flex-1 flex-col text-left"
                      title="Click to switch · Double-click to rename"
                    >
                      <span className="truncate text-[11px] font-medium">{ws.name}</span>
                      <span className="truncate text-[10px] text-[var(--app-muted,#787b86)]">
                        {ws.symbol} · {ws.timeframe} · {ws.chartLayout}
                      </span>
                    </button>
                  )}

                  {!isEditing && (
                    <div className="flex shrink-0 items-center gap-0.5 opacity-70 group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(ws.id);
                          setDraftName(ws.name);
                        }}
                        title="Rename"
                        className="rounded px-1 py-0.5 text-[10px] hover:bg-white/[0.08]"
                      >
                        Ren
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDuplicate(ws.id);
                          setOpen(false);
                        }}
                        title="Duplicate workspace"
                        className="rounded px-1 py-0.5 text-[10px] hover:bg-white/[0.08]"
                      >
                        Dup
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExport(ws)}
                        title="Export workspace JSON"
                        className="rounded px-1 py-0.5 text-[10px] hover:bg-white/[0.08]"
                      >
                        Exp
                      </button>
                      {workspaces.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDelete(ws.id)}
                          title="Delete workspace"
                          className="rounded px-1 py-0.5 text-[10px] text-rose-400 hover:bg-rose-500/15"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
