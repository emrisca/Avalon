import { useEffect, useState } from "react";
import { UiButton, UiInput } from "@avalon/ui-chrome";
import {
  Dialog,
  DialogContent,
  DialogBackdrop,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { liveRequest, type LiveConnection } from "../live-desk/live-client";
import { mcptRequest } from "../quant-lab/mcpt-client";
import type { TransportAdapter } from "@avalon/ipc-client";
import type {
  LiveStatus,
  HealthResponse,
  LiveStrategy,
} from "../../types/mcpt";
import "../../design-system/terminal.css";

const desks = ["chart-desk", "quant-lab", "live-desk"];
const labels = ["Chart Desk", "Quant Lab", "Live Desk"];
const ny = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/New_York",
  timeStyle: "medium",
});
export function Terminal({
  day,
  theme,
  switchDesk,
  symbols,
  jump,
  studies,
  connection,
  transport,
}: {
  day: boolean;
  theme: (day: boolean) => void;
  switchDesk: (view: string) => void;
  symbols: string[];
  jump: (symbol: string) => void;
  studies: () => void;
  connection: LiveConnection;
  transport: TransportAdapter;
}) {
  const [open, show] = useState(false);
  const [query, search] = useState("");

  const [now, tick] = useState(new Date());
  const [engine, setEngine] = useState("Checking MCPT");
  const [server, setServer] = useState("Checking Compaq");
  const [job, setJob] = useState(0);
  const [rules, setRules] = useState<LiveStrategy[]>([]);
  const [index, highlight] = useState(0);
  useEffect(() => {
    document.documentElement.dataset.terminal = day ? "day" : "carbon";
  }, [day]);
  useEffect(() => {
    const request = liveRequest(connection, transport);
    let alive = true;
    function poll() {
      const start = performance.now();
      mcptRequest<HealthResponse>("/api/health")
        .then((h) => {
          if (alive) setEngine("MCPT · " + h.cpu_count + " cores");
        })
        .catch(() => {
          if (alive) setEngine("MCPT offline");
        });
      request<LiveStatus>("status")
        .then((s) => {
          if (alive)
            setServer(
              "Compaq · " +
                s.service_state +
                " · " +
                Math.round(performance.now() - start) +
                " ms",
            );
        })
        .catch(() => {
          if (alive) setServer("Compaq offline");
        });
    }
    poll();
    const refresh = setInterval(poll, 30000);
    const clock = setInterval(() => tick(new Date()), 1000);
    const update = (e: Event) => setJob((e as CustomEvent<number>).detail);
    function key(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        e.stopPropagation();
        search("");
        highlight(0);
        show(true);
        request<LiveStrategy[]>("strategies")
          .then(setRules)
          .catch(() => setRules([]));
      } else if (["1", "2", "3"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        show(false);
        switchDesk(desks[Number(e.key) - 1]!);
      }
    }
    window.addEventListener("keydown", key, true);
    window.addEventListener("avalon-job", update);
    return () => {
      alive = false;
      clearInterval(refresh);
      clearInterval(clock);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("avalon-job", update);
    };
  }, [connection, transport, switchDesk]);
  function route(desk: string, selector?: string) {
    switchDesk(desk);
    if (selector)
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(selector)?.click(),
      );
  }
  const commands: [string, () => void][] = [
    ...labels.map((label, i): [string, () => void] => [
      label,
      () => switchDesk(desks[i]!),
    ]),
    ["Open Strategy Studio", () => route("quant-lab", ".ql-studio-trigger")],
    [
      "Run MCPT with current settings",
      () => route("quant-lab", ".ql-controls button[type=submit]"),
    ],
    [
      "Chart indicators",
      () => {
        route("chart-desk");
        studies();
      },
    ],
    [day ? "Carbon Slate" : "Nordic Daylight", () => theme(!day)],
    ...symbols.map((s): [string, () => void] => [
      "Chart · " + s,
      () => {
        route("chart-desk");
        jump(s);
      },
    ]),
    ...rules
      .filter((r) => r.enabled)
      .map((r): [string, () => void] => [
        "Pause · " + r.id,
        async () => {
          if (!window.confirm("Pause paper strategy " + r.id + " and reload?"))
            return;
          try {
            await liveRequest(connection, transport)("strategy", {
              strategy: r.id,
              body: { enabled: false, auto_reload: true },
            });
            route("live-desk");
          } catch (e) {
            window.alert(String(e));
          }
        },
      ]),
  ];
  const matches = open
    ? commands.filter(([label]) =>
        label.toLowerCase().includes(query.toLowerCase()),
      )
    : [];
  function pick(i: number) {
    show(false);
    matches[i]?.[1]();
  }
  return (
    <>
      <div className="terminal-strip">
        <UiButton
          size="xs"
          variant="ghost"
          onClick={() =>
            window.dispatchEvent(
              new KeyboardEvent("keydown", { key: "k", ctrlKey: true }),
            )
          }
        >
          ⌘ K　Commands
        </UiButton>
        <span>{engine}</span>
        <span>{server}</span>
        {job > 0 && (
          <>
            <progress value={job} max={1} />
            {Math.round(job * 100)}%
          </>
        )}
        <time>
          {now.toISOString().slice(11, 19)} UTC　{ny.format(now)} NY
        </time>
        <UiButton size="xs" variant="ghost" onClick={() => theme(!day)}>
          {day ? "Nordic Daylight" : "Carbon Slate"}
        </UiButton>
      </div>
      <Dialog open={open} onOpenChange={show}>
        <DialogBackdrop className="terminal-shade" />
        <DialogContent className="terminal-palette">
          <DialogTitle>Commands</DialogTitle>
          <UiInput
            autoFocus
            placeholder="Search desks, actions or symbols…"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              highlight(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                pick(index);
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const next = Math.max(
                  0,
                  Math.min(
                    matches.length - 1,
                    index + (e.key === "ArrowDown" ? 1 : -1),
                  ),
                );
                highlight(next);
                document
                  .getElementById("cmd" + next)
                  ?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <div>
            {matches.map(([label], i) => (
              <UiButton
                id={"cmd" + i}
                variant="ghost"
                key={label}
                aria-pressed={i === index}
                onClick={() => pick(i)}
              >
                {label}
              </UiButton>
            ))}
            {!matches.length && "No matching commands"}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
