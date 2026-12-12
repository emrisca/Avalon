import { useState } from "react";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { flexRender, getCoreRowModel, getFilteredRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import { UiButton, UiInput, useDraggableDialog } from "@avalon/ui-chrome";

import type { DomBookRow, DomBookSnapshot } from "../render/dom-pulling-stacking";

const fields = [
  ["price", "Price"], ["bidOrders", "Bid orders"], ["bidSize", "Bid size"],
  ["bidPS", "Bid P/S"], ["askPS", "Ask P/S"], ["askSize", "Ask size"],
  ["askOrders", "Ask orders"], ["sessionVolume", "Session vol"],
  ["cumulativeBid", "Cum bid"], ["cumulativeAsk", "Cum ask"],
] as const satisfies readonly (readonly [keyof DomBookRow, string])[];

const columns: ColumnDef<DomBookRow>[] = fields.map(([accessorKey, header]) => ({
  accessorKey, header, cell: ({ getValue }) => getValue() ?? "—",
}));

export default function DomBookDialog({ snapshot, close }: { snapshot: DomBookSnapshot; close: () => void }) {
  const [filter, setFilter] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const drag = useDraggableDialog(true);
  const table = useReactTable({
    data: snapshot.rows, columns, state: { globalFilter: filter },
    getCoreRowModel: getCoreRowModel(), getFilteredRowModel: getFilteredRowModel(),
    getColumnCanGlobalFilter: () => true,
  });
  const rows = table.getRowModel().rows;
  async function copy(format: "CSV" | "JSON") {
    const visible = rows.map(row => row.original);
    const csv = [fields.map(([, label]) => label).join(","),
      ...visible.map(row => fields.map(([key]) => row[key] ?? "").join(","))].join("\r\n");
    try {
      await navigator.clipboard.writeText(format === "CSV"
        ? csv
        : JSON.stringify({ ...snapshot, rows: visible }, null, 2));
      setError("");
      setMessage(`Copied ${visible.length} ${visible.length === 1 ? "row" : "rows"} as ${format}.`);
    } catch {
      setMessage("");
      setError("Avalon could not write to the clipboard.");
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogBackdrop className="fixed inset-0 z-50 bg-transparent" />
      <DialogContent style={drag.dialogStyle}
        className="fixed left-1/2 top-1/2 z-50 flex max-h-[85vh] w-[min(920px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-[var(--app-border)] bg-[var(--app-surface-bg)] text-[var(--app-text)] shadow-2xl">
        <header {...drag.dragHandleProps} className="flex items-start justify-between gap-3 border-b border-[var(--app-border)] px-4 py-3">
          <div>
            <DialogTitle className="text-sm font-semibold">Order book snapshot</DialogTitle>
            <DialogDescription className="text-xs text-[var(--app-muted)]">
              {snapshot.symbol} · {snapshot.tickGroup}× · {new Date(snapshot.capturedAt).toLocaleTimeString()}
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close book table" render={<UiButton variant="ghost" />}>×</DialogClose>
        </header>
        <div className="flex flex-wrap items-center gap-2 px-4 py-2">
          <UiInput className="max-w-40" aria-label="Filter book rows" placeholder="Filter rows" value={filter} onChange={event => {
            setFilter(event.target.value);
            setMessage("");
            setError("");
          }} />
          <UiButton onClick={() => void copy("CSV")} disabled={!rows.length}>Copy CSV</UiButton>
          <UiButton onClick={() => void copy("JSON")} disabled={!rows.length}>Copy JSON</UiButton>
          {message && <span role="status" className="text-xs">{message}</span>}
          {error && <span role="alert" className="text-xs">{error}</span>}
        </div>
        <div role="region" aria-label="Order book rows" tabIndex={0}
          className="min-h-0 overflow-auto px-4 pb-4 focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[var(--app-accent)]">
          <table className="w-full whitespace-nowrap text-right font-mono text-xs leading-7 tabular-nums">
            <thead className="sticky top-0 bg-[var(--app-surface-bg)]">
              {table.getHeaderGroups().map(group => (
                <tr key={group.id}>{group.headers.map(header => (
                  <th scope="col" className="border-b border-[var(--app-border)] px-2" key={header.id}>
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </th>
                ))}</tr>
              ))}
            </thead>
            <tbody>{rows.map(row => (
              <tr key={row.id}>{row.getVisibleCells().map(cell => (
                <td key={cell.id} className="border-b border-[var(--app-border)] px-2">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </td>
              ))}</tr>
            ))}</tbody>
          </table>
          {rows.length === 0 && <p className="py-3 text-xs">{filter ? "No rows match the filter." : "No book levels received yet."}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
