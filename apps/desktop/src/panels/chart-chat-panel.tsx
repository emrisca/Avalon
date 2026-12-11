import { useCallback, useEffect, useRef, useState } from "react";
import type { MarketDataSourceId, StudyRunResponse, TransportAdapter } from "@avalon/ipc-client";
import { UiButton } from "@avalon/ui-chrome";
import type { ChartSeriesSnapshot } from "./chart-panel";
import type { OverlayVisibility } from "../render/webgl2-orderflow-overlay";
import { fetchDeribitOptionsSnapshot, resolveDeribitCurrency } from "../data/deribit-options";

export type CliProvider = "antigravity" | "codex";

interface CliAssistantStatus {
  agy_installed: boolean;
  agy_path: string | null;
  agy_version: string | null;
  codex_installed: boolean;
  codex_path: string | null;
  codex_version: string | null;
}

interface CliAssistantResponse {
  reply: string;
  provider: string;
  duration_ms: number;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  provider?: CliProvider;
  durationMs?: number;
}

interface ChartChatSettings {
  provider: CliProvider;
  includeContext: boolean;
  agyBinary: string;
  codexBinary: string;
  agyModel: string;
  codexModel: string;
}

const CHAT_SETTINGS_KEY = "avalon.chartChatSettings.v1";

const DEFAULT_CHAT_SETTINGS: ChartChatSettings = {
  provider: "antigravity",
  includeContext: true,
  agyBinary: "",
  codexBinary: "",
  agyModel: "",
  codexModel: "",
};

function loadChatSettings(): ChartChatSettings {
  if (typeof window === "undefined") return { ...DEFAULT_CHAT_SETTINGS };
  try {
    const raw = window.localStorage.getItem(CHAT_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_CHAT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ChartChatSettings>;
    const provider: CliProvider = parsed.provider === "codex" ? "codex" : "antigravity";
    return {
      ...DEFAULT_CHAT_SETTINGS,
      ...parsed,
      provider,
      includeContext: typeof parsed.includeContext === "boolean" ? parsed.includeContext : true,
    };
  } catch {
    return { ...DEFAULT_CHAT_SETTINGS };
  }
}

function providerLabel(p: CliProvider): string {
  return p === "codex" ? "Codex" : "Antigravity";
}

export interface ChartChatPanelProps {
  transport: TransportAdapter;
  symbol: string;
  timeframe: string;
  dataSource: MarketDataSourceId;
  seriesSnapshotRef: { current: ChartSeriesSnapshot };
  overlayVisibility: OverlayVisibility;
  activeStudies: readonly StudyRunResponse[];
}

const QUICK_PROMPTS: ReadonlyArray<{ label: string; prompt: string }> = [
  { label: "Analyze setup", prompt: "Analyze the current chart structure, trend, and key levels." },
  { label: "Key levels", prompt: "List the nearest support, resistance, and GEX/TPO levels to watch." },
  { label: "Order flow", prompt: "Summarize what the active order-flow indicators suggest right now." },
  { label: "Risk check", prompt: "Give invalidation levels and key risks for longs and shorts here." },
];

export function ChartChatPanel({
  transport,
  symbol,
  timeframe,
  dataSource,
  seriesSnapshotRef,
  overlayVisibility,
  activeStudies,
}: ChartChatPanelProps) {
  const [settings, setSettings] = useState<ChartChatSettings>(() => loadChatSettings());
  const [status, setStatus] = useState<CliAssistantStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [launchingLogin, setLaunchingLogin] = useState(false);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(CHAT_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors
    }
  }, [settings]);

  const refreshStatus = useCallback(() => {
    setChecking(true);
    void transport
      .invokeJson<Record<string, never>, CliAssistantStatus>("check_cli_assistants", {})
      .then((res) => setStatus(res))
      .catch(() => setStatus(null))
      .finally(() => setChecking(false));
  }, [transport]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  const handleLaunchSignIn = useCallback(async () => {
    if (launchingLogin) return;
    setLaunchingLogin(true);
    setLoginNotice(null);
    const provider = settings.provider;
    const binaryOverride =
      provider === "antigravity" ? settings.agyBinary.trim() : settings.codexBinary.trim();
    try {
      const cmd = await transport.invokeJson<
        { provider: CliProvider; binary_override?: string },
        string
      >("launch_cli_login", {
        provider,
        ...(binaryOverride ? { binary_override: binaryOverride } : {}),
      });
      setLoginNotice(`Opened Terminal with: ${cmd}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLoginNotice(msg);
    } finally {
      setLaunchingLogin(false);
    }
  }, [launchingLogin, settings, transport]);

  const buildChartContextBlock = useCallback(async (): Promise<string> => {
    const snap = seriesSnapshotRef.current;
    const n = snap.closes.length;
    const lines: string[] = [
      "[Avalon Chart Context]",
      `Symbol: ${symbol} | Timeframe: ${timeframe} | Feed: ${dataSource}`,
    ];

    if (n > 0) {
      const lastO = snap.opens?.[n - 1] ?? snap.closes[n - 1];
      const lastH = snap.highs?.[n - 1] ?? snap.closes[n - 1];
      const lastL = snap.lows?.[n - 1] ?? snap.closes[n - 1];
      const lastC = snap.closes[n - 1];
      const lastV = snap.volumes[n - 1] ?? 0;
      lines.push(
        `Last bar: O=${lastO.toFixed(2)} H=${lastH.toFixed(2)} L=${lastL.toFixed(2)} C=${lastC.toFixed(2)} Vol=${lastV.toFixed(2)}`,
      );

      const lookback = Math.min(20, n);
      const start = n - lookback;
      let hi = -Infinity;
      let lo = Infinity;
      let buySum = 0;
      let sellSum = 0;
      for (let i = start; i < n; i++) {
        const h = snap.highs?.[i] ?? snap.closes[i];
        const l = snap.lows?.[i] ?? snap.closes[i];
        if (h > hi) hi = h;
        if (l < lo) lo = l;
        buySum += snap.buyVolumes[i] ?? 0;
        sellSum += snap.sellVolumes[i] ?? 0;
      }
      const startClose = snap.closes[start];
      const pct = startClose > 0 ? ((lastC - startClose) / startClose) * 100 : 0;
      lines.push(
        `Last ${lookback} bars: High=${hi.toFixed(2)} Low=${lo.toFixed(2)} Change=${pct >= 0 ? "+" : ""}${pct.toFixed(2)}% EstDelta=${(buySum - sellSum).toFixed(2)}`,
      );
    }

    const activeLayers: string[] = [];
    if (overlayVisibility.footprint) activeLayers.push("Footprint Bid/Ask");
    if (overlayVisibility.tpo) activeLayers.push("TPO Market Profile");
    if (overlayVisibility.vrvp) activeLayers.push("VRVP");
    if (overlayVisibility.sessionVp) activeLayers.push("Session VP");
    if (overlayVisibility.heatmap) activeLayers.push("Order Book Heatmap");
    if (overlayVisibility.tradeBubbles) activeLayers.push("Large Trade Bubbles");
    if (overlayVisibility.deltaBubblesPro) activeLayers.push("Delta Bubbles Pro");
    if (overlayVisibility.cvdPane) activeLayers.push("CVD Pane");
    if (overlayVisibility.gexProfile) activeLayers.push("Deribit GEX");
    if (overlayVisibility.expectedMove) activeLayers.push("Deribit Expected Move");
    if (overlayVisibility.marketStructure) activeLayers.push("Market Structure");
    if (overlayVisibility.vwapKeyLevels) activeLayers.push("VWAP Key Levels");
    if (overlayVisibility.tradingSessions) activeLayers.push("Trading Sessions");
    for (const st of activeStudies) {
      activeLayers.push(st.label);
    }
    if (activeLayers.length > 0) {
      lines.push(`Active indicators: ${activeLayers.join(", ")}`);
    }

    const deribitCcy = resolveDeribitCurrency(symbol);
    if (deribitCcy && (overlayVisibility.gexProfile || overlayVisibility.expectedMove)) {
      const opt = await fetchDeribitOptionsSnapshot(deribitCcy);
      if (opt) {
        lines.push(
          `Deribit ${opt.currency} Options: NetGEX=$${(opt.netGexUsd / 1e6).toFixed(1)}M | CallWall=${opt.callWall ?? "n/a"} | PutWall=${opt.putWall ?? "n/a"} | GammaFlip=${opt.gammaFlip ? Math.round(opt.gammaFlip) : "n/a"} | MaxPain=${opt.maxPain ?? "n/a"} | FrontEM=${opt.frontExpectedMovePct ? opt.frontExpectedMovePct.toFixed(1) + "%" : "n/a"}`,
        );
      }
    }

    return lines.join("\n");
  }, [activeStudies, dataSource, overlayVisibility, seriesSnapshotRef, symbol, timeframe]);

  const sendPrompt = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sending) return;

      const provider = settings.provider;
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        text,
        provider,
      };
      setMessages((prev) => [...prev, userMsg]);
      setDraft("");
      setSending(true);

      try {
        const recentHistory = messages
          .filter((m) => m.role !== "error")
          .slice(-4)
          .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`)
          .join("\n\n");

        const parts: string[] = [
          "You are a concise trading chart assistant inside Avalon. Use short, direct sentences. Do not give financial advice.",
        ];
        if (settings.includeContext) {
          parts.push(await buildChartContextBlock());
        }
        if (recentHistory) {
          parts.push(`[Recent Conversation]\n${recentHistory}`);
        }
        parts.push(`[User Question]\n${text}`);

        const fullPrompt = parts.join("\n\n");
        const binaryOverride =
          provider === "antigravity" ? settings.agyBinary.trim() : settings.codexBinary.trim();
        const model =
          provider === "antigravity" ? settings.agyModel.trim() : settings.codexModel.trim();

        const res = await transport.invokeJson<
          {
            provider: CliProvider;
            prompt: string;
            binary_override?: string;
            model?: string;
          },
          CliAssistantResponse
        >("run_cli_assistant", {
          provider,
          prompt: fullPrompt,
          ...(binaryOverride ? { binary_override: binaryOverride } : {}),
          ...(model ? { model } : {}),
        });

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            text: res.reply,
            provider,
            durationMs: res.duration_ms,
          },
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: "error",
            text: msg,
            provider,
          },
        ]);
      } finally {
        setSending(false);
      }
    },
    [buildChartContextBlock, messages, sending, settings, transport],
  );

  const selectedInstalled =
    settings.provider === "antigravity"
      ? Boolean(status?.agy_installed || settings.agyBinary.trim())
      : Boolean(status?.codex_installed || settings.codexBinary.trim());
  const selectedVersion =
    settings.provider === "antigravity" ? status?.agy_version : status?.codex_version;

  return (
    <div className="flex h-full flex-col bg-[var(--app-panel-bg,#131722)] text-[#d1d4dc]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--app-border,#2a2e39)] px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold text-[#f1f3f8]">Chart Assistant</span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
              selectedInstalled
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-amber-500/15 text-amber-300"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                selectedInstalled ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {checking ? "Checking" : selectedInstalled ? "Ready" : "Not found"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={launchingLogin}
            onClick={() => void handleLaunchSignIn()}
            title={`Open Terminal to sign in to ${providerLabel(settings.provider)}`}
            className="rounded border border-[#2f3545] bg-[#1a1f2c] px-1.5 py-0.5 text-[11px] text-[#cfd4e0] transition-colors hover:border-[#495167] hover:text-white disabled:opacity-50"
          >
            {launchingLogin ? "Opening..." : "Sign in"}
          </button>
          <button
            type="button"
            onClick={() => setShowConfig((v) => !v)}
            title="CLI path and model settings"
            className={`rounded px-1.5 py-0.5 text-[11px] transition-colors ${
              showConfig
                ? "bg-white/10 text-white"
                : "text-[#868c9b] hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            Config
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="rounded px-1.5 py-0.5 text-[11px] text-[#868c9b] hover:bg-white/[0.06] hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Provider Switcher */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--app-border,#2a2e39)] px-3 py-2">
        <div className="flex rounded-md border border-[#2a2e39] bg-[#0f131c] p-0.5">
          {(["antigravity", "codex"] as const).map((p) => {
            const active = settings.provider === p;
            const installed = p === "antigravity" ? status?.agy_installed : status?.codex_installed;
            return (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setSettings((prev) => ({ ...prev, provider: p }));
                  setLoginNotice(null);
                }}
                className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? "bg-[#252a37] text-white"
                    : "text-[#868c9b] hover:text-[#d1d4dc]"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    installed ? "bg-emerald-400" : "bg-[#555b6a]"
                  }`}
                />
                {providerLabel(p)}
              </button>
            );
          })}
        </div>

        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-[#9aa1b2]">
          <input
            type="checkbox"
            checked={settings.includeContext}
            onChange={(e) =>
              setSettings((prev) => ({ ...prev, includeContext: e.target.checked }))
            }
            className="h-3.5 w-3.5 rounded border-[#363c4d] bg-[#0f131c] accent-sky-400"
          />
          <span>Chart data</span>
        </label>
      </div>

      {/* Terminal Sign-In Notice */}
      {loginNotice && (
        <div className="flex items-center justify-between gap-2 border-b border-[#2a2e39] bg-[#101624] px-3 py-1.5 font-mono text-[10.5px] text-sky-200">
          <span className="truncate">{loginNotice}</span>
          <button
            type="button"
            onClick={() => {
              setLoginNotice(null);
              refreshStatus();
            }}
            className="shrink-0 text-sky-300 hover:text-white"
          >
            Re-scan
          </button>
        </div>
      )}

      {/* Optional CLI Config Drawer */}
      {showConfig && (
        <div className="space-y-2 border-b border-[var(--app-border,#2a2e39)] bg-[#0f131c] px-3 py-2.5 text-[11px]">
          <div className="flex items-center justify-between text-[#9aa1b2]">
            <span>
              {providerLabel(settings.provider)} CLI{" "}
              {selectedVersion ? `(${selectedVersion})` : ""}
            </span>
            <button
              type="button"
              onClick={refreshStatus}
              className="text-sky-400 hover:text-sky-300"
            >
              Re-scan
            </button>
          </div>
          <label className="block space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-[#787e8d]">
              Custom binary path (optional)
            </span>
            <input
              type="text"
              value={settings.provider === "antigravity" ? settings.agyBinary : settings.codexBinary}
              onChange={(e) => {
                const v = e.target.value;
                setSettings((prev) =>
                  settings.provider === "antigravity"
                    ? { ...prev, agyBinary: v }
                    : { ...prev, codexBinary: v },
                );
              }}
              placeholder={
                settings.provider === "antigravity" ? "~/.local/bin/agy" : "/opt/homebrew/bin/codex"
              }
              className="w-full rounded border border-[#2a2e39] bg-[#131722] px-2 py-1 font-mono text-[11px] text-[#e6e8ee] outline-none focus:border-sky-500"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-[#787e8d]">
              Model override (optional)
            </span>
            <input
              type="text"
              value={settings.provider === "antigravity" ? settings.agyModel : settings.codexModel}
              onChange={(e) => {
                const v = e.target.value;
                setSettings((prev) =>
                  settings.provider === "antigravity"
                    ? { ...prev, agyModel: v }
                    : { ...prev, codexModel: v },
                );
              }}
              placeholder={settings.provider === "antigravity" ? "default" : "o3 / gpt-5"}
              className="w-full rounded border border-[#2a2e39] bg-[#131722] px-2 py-1 font-mono text-[11px] text-[#e6e8ee] outline-none focus:border-sky-500"
            />
          </label>
        </div>
      )}

      {/* Setup Banner when selected CLI is not detected */}
      {!checking && !selectedInstalled && (
        <div className="m-3 rounded-lg border border-amber-500/30 bg-amber-950/25 p-3 text-[11px] leading-relaxed text-amber-100">
          <div className="font-semibold text-amber-200">
            {providerLabel(settings.provider)} CLI not found
          </div>
          <p className="mt-1 text-amber-100/80">
            Click Sign in to open Terminal, or install the CLI manually and click Re-scan.
          </p>
          <pre className="mt-2 overflow-x-auto rounded bg-[#0c0f16] px-2.5 py-2 font-mono text-[10.5px] text-[#e6e8ee]">
            {settings.provider === "antigravity"
              ? "agy install\nagy"
              : "npm install -g @openai/codex\ncodex login"}
          </pre>
          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleLaunchSignIn()}
              className="rounded bg-amber-500/25 px-2.5 py-0.5 font-medium text-amber-100 hover:bg-amber-500/35"
            >
              Open Terminal Sign-in
            </button>
            <button
              type="button"
              onClick={refreshStatus}
              className="rounded border border-amber-500/30 px-2 py-0.5 text-amber-200 hover:bg-amber-500/15"
            >
              Re-scan
            </button>
          </div>
        </div>
      )}

      {/* Message List */}
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
        {messages.length === 0 ? (
          <div className="space-y-3 pt-2">
            <p className="text-[12px] text-[#8c93a4]">
              Ask about <span className="font-medium text-[#e6e8ee]">{symbol}</span> ({timeframe}).
              Avalon sends live price, candle range, and active indicator levels with your prompt.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendPrompt(q.prompt)}
                  className="rounded-md border border-[#2a2e39] bg-[#181c27] px-2.5 py-1 text-[11px] text-[#cfd4e0] transition-colors hover:border-[#3e4557] hover:bg-[#222736] hover:text-white disabled:opacity-50"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={
                m.role === "user"
                  ? "ml-6 rounded-lg border border-sky-500/25 bg-sky-950/35 px-3 py-2 text-[12px] text-[#edf2f7]"
                  : m.role === "error"
                    ? "rounded-lg border border-rose-500/35 bg-rose-950/35 px-3 py-2 font-mono text-[11px] text-rose-200"
                    : "rounded-lg border border-[#262b38] bg-[#181c27] px-3 py-2 text-[12px] text-[#e2e6ef]"
              }
            >
              <div className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</div>
              {m.role === "error" && (
                <div className="mt-2 flex items-center justify-end border-t border-rose-500/20 pt-1.5">
                  <button
                    type="button"
                    onClick={() => void handleLaunchSignIn()}
                    className="rounded bg-rose-500/20 px-2 py-0.5 font-sans text-[10.5px] font-medium text-rose-100 hover:bg-rose-500/35"
                  >
                    Sign in via Terminal
                  </button>
                </div>
              )}
              {m.role === "assistant" && (
                <div className="mt-1.5 flex items-center justify-between border-t border-white/[0.06] pt-1 text-[10px] text-[#787e8d]">
                  <span>
                    {providerLabel(m.provider ?? settings.provider)} CLI
                    {m.durationMs ? ` · ${(m.durationMs / 1000).toFixed(1)}s` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard.writeText(m.text).catch(() => {});
                        setCopiedId(m.id);
                        window.setTimeout(() => setCopiedId(null), 1500);
                      }
                    }}
                    className="hover:text-white"
                  >
                    {copiedId === m.id ? "Copied" : "Copy"}
                  </button>
                </div>
              )}
            </div>
          ))
        )}

        {sending && (
          <div className="rounded-lg border border-[#262b38] bg-[#181c27] px-3 py-2 text-[11px] text-[#9aa1b2]">
            Running {providerLabel(settings.provider)} CLI...
          </div>
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-[var(--app-border,#2a2e39)] p-2.5">
        <div className="flex flex-col gap-2 rounded-lg border border-[#2c3140] bg-[#0f131c] p-2 focus-within:border-[#4b556b]">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendPrompt(draft);
              }
            }}
            rows={2}
            placeholder={`Ask ${providerLabel(settings.provider)} about ${symbol}...`}
            aria-label="Chart assistant message"
            className="w-full resize-none bg-transparent text-[12px] text-[#e6e8ee] placeholder-[#687082] outline-none"
          />
          <div className="flex items-center justify-between">
            <span className="font-mono text-[10px] text-[#687082]">
              {symbol} · {timeframe}
            </span>
            <UiButton
              size="sm"
              variant="secondary"
              disabled={sending || draft.trim().length === 0}
              onClick={() => void sendPrompt(draft)}
            >
              {sending ? "Sending..." : "Send"}
            </UiButton>
          </div>
        </div>
      </div>
    </div>
  );
}
