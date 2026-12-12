import type { TransportAdapter } from "@avalon/ipc-client";
import type { ChartAlert } from "../alerts/alert-engine";
import type { HeatmapColumn } from "../render/orderbook-heatmap";

const REMOTE_NODE_URL_KEY = "avalon.remoteNodeUrl.v1";

let activeTransport: TransportAdapter | null = null;

export function setRemoteNodeTransport(transport: TransportAdapter | null): void {
  activeTransport = transport;
}

export interface AvalonNodeHealth {
  ok: boolean;
  service: string;
  hostname: string;
  uptime_sec: number;
  symbols: string[];
  heatmap_rows: number;
  trade_rows?: number;
  gex_rows?: number;
  candle_rows?: number;
  active_alerts: number;
  alert_logs: number;
  discord_configured: boolean;
}

export interface NodeTradeRecord {
  timeMs: number;
  timeSec: number;
  price: number;
  size: number;
  side: "buy" | "sell";
}

export interface NodeGexSnapshot {
  timeSec: number;
  spot: number;
  netGex: number;
  callWall: number | null;
  putWall: number | null;
  gammaFlip: number | null;
  maxPain: number | null;
}

export interface NodeCandleRecord {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function normalizeNodeUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (!/^https?:\/\//i.test(trimmed)) return `http://${trimmed}`;
  return trimmed;
}

export function loadStoredRemoteNodeUrl(): string {
  try {
    return normalizeNodeUrl(localStorage.getItem(REMOTE_NODE_URL_KEY) || "");
  } catch {
    return "";
  }
}

export function saveStoredRemoteNodeUrl(url: string): string {
  const norm = normalizeNodeUrl(url);
  try {
    if (norm) localStorage.setItem(REMOTE_NODE_URL_KEY, norm);
    else localStorage.removeItem(REMOTE_NODE_URL_KEY);
  } catch {
    // ignore storage errors
  }
  return norm;
}

async function nodeRequest<T>(
  baseUrl: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  bodyObj?: unknown,
): Promise<{ status: number; data: T }> {
  const url = normalizeNodeUrl(baseUrl);
  const bodyStr = bodyObj !== undefined ? JSON.stringify(bodyObj) : undefined;

  // In Tauri desktop, proxy via Rust to avoid WKWebView CSP / macOS ATS http:// restrictions
  if (activeTransport && activeTransport.kind === "tauri") {
    const resp = await activeTransport.invokeJson<
      { base_url: string; method: string; path: string; body?: string },
      { status: number; body: string }
    >("proxy_remote_node", {
      base_url: url,
      method,
      path,
      ...(bodyStr !== undefined ? { body: bodyStr } : {}),
    });
    const parsed = resp.body ? (JSON.parse(resp.body) as T) : ({} as T);
    return { status: resp.status, data: parsed };
  }

  const res = await fetch(`${url}${path}`, {
    method,
    cache: "no-store",
    ...(bodyStr !== undefined
      ? { headers: { "Content-Type": "application/json" }, body: bodyStr }
      : {}),
  });
  const text = await res.text();
  const parsed = text ? (JSON.parse(text) as T) : ({} as T);
  return { status: res.status, data: parsed };
}

export async function fetchNodeHealth(baseUrl: string): Promise<AvalonNodeHealth> {
  const { status, data } = await nodeRequest<AvalonNodeHealth>(baseUrl, "GET", "/api/health");
  if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`);
  return data;
}

export function heatmapStepSecForTimeframe(timeframe: string): number {
  const tf = timeframe.trim().toLowerCase();
  if (tf === "1m" || tf === "1") return 15;
  if (tf === "3m" || tf === "3") return 30;
  if (tf === "5m" || tf === "5") return 60;
  if (tf === "15m" || tf === "15") return 180;
  if (tf === "30m" || tf === "30") return 300;
  if (tf === "1h" || tf === "60") return 600;
  if (tf === "2h" || tf === "120") return 900;
  if (tf === "4h" || tf === "240") return 1800;
  if (tf === "1d" || tf === "d") return 3600;
  return 60;
}

export async function fetchNodeHeatmap(
  baseUrl: string,
  symbol: string,
  limit = 1200,
  stepSec = 0,
): Promise<HeatmapColumn[]> {
  if (!normalizeNodeUrl(baseUrl)) return [];
  const stepParam = stepSec > 0 ? `&step=${Math.round(stepSec)}` : "";
  const { status, data } = await nodeRequest<{ columns?: HeatmapColumn[] }>(
    baseUrl,
    "GET",
    `/api/heatmap?symbol=${encodeURIComponent(symbol)}&limit=${limit}${stepParam}`,
  );
  if (status < 200 || status >= 300) return [];
  return Array.isArray(data.columns) ? data.columns : [];
}

export async function fetchNodeTrades(
  baseUrl: string,
  symbol: string,
  limit = 4000,
  sinceMs = 0,
): Promise<NodeTradeRecord[]> {
  if (!normalizeNodeUrl(baseUrl)) return [];
  const sinceParam = sinceMs > 0 ? `&since_ms=${Math.round(sinceMs)}` : "";
  const { status, data } = await nodeRequest<{ trades?: NodeTradeRecord[] }>(
    baseUrl,
    "GET",
    `/api/trades?symbol=${encodeURIComponent(symbol)}&limit=${limit}${sinceParam}`,
  );
  if (status < 200 || status >= 300) return [];
  return Array.isArray(data.trades) ? data.trades : [];
}

export async function fetchNodeGexHistory(
  baseUrl: string,
  currency: "BTC" | "ETH",
  limit = 500,
): Promise<NodeGexSnapshot[]> {
  if (!normalizeNodeUrl(baseUrl)) return [];
  const { status, data } = await nodeRequest<{ snapshots?: NodeGexSnapshot[] }>(
    baseUrl,
    "GET",
    `/api/gex/history?currency=${encodeURIComponent(currency)}&limit=${limit}`,
  );
  if (status < 200 || status >= 300) return [];
  return Array.isArray(data.snapshots) ? data.snapshots : [];
}

export async function fetchNodeCandles(
  baseUrl: string,
  symbol: string,
  interval = "1m",
  limit = 1500,
): Promise<NodeCandleRecord[]> {
  if (!normalizeNodeUrl(baseUrl)) return [];
  const { status, data } = await nodeRequest<{ candles?: NodeCandleRecord[] }>(
    baseUrl,
    "GET",
    `/api/candles?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=${limit}`,
  );
  if (status < 200 || status >= 300) return [];
  return Array.isArray(data.candles) ? data.candles : [];
}

export async function syncNodeAlerts(
  baseUrl: string,
  alerts: readonly ChartAlert[],
): Promise<{ ok: boolean; active_alerts: number }> {
  if (!normalizeNodeUrl(baseUrl)) return { ok: false, active_alerts: 0 };
  const payload = {
    alerts: alerts.map((a) => ({
      id: a.id,
      symbol: a.symbol,
      name: a.name,
      operator: a.conditions[0]?.operator ?? "crossing",
      target_price: a.conditions[0]?.value ?? 0,
      trigger_mode: a.trigger,
      status: a.status,
      message: a.message,
    })),
  };
  const { status, data } = await nodeRequest<{ ok: boolean; active_alerts: number }>(
    baseUrl,
    "PUT",
    "/api/alerts",
    payload,
  );
  if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`);
  return data;
}

export async function saveNodeDiscordWebhook(
  baseUrl: string,
  webhookUrl: string,
): Promise<{ ok: boolean; discord_configured: boolean }> {
  const { status, data } = await nodeRequest<{
    ok?: boolean;
    discord_configured?: boolean;
    error?: string;
  }>(baseUrl, "PUT", "/api/config", { discord_webhook_url: webhookUrl.trim() });
  if (status < 200 || status >= 300) throw new Error(data.error || `HTTP ${status}`);
  return { ok: Boolean(data.ok), discord_configured: Boolean(data.discord_configured) };
}

export async function testNodeDiscord(
  baseUrl: string,
  webhookUrl?: string,
): Promise<{ ok: boolean; status: string }> {
  const { status, data } = await nodeRequest<{
    ok?: boolean;
    status?: string;
    error?: string;
  }>(
    baseUrl,
    "POST",
    "/api/discord/test",
    webhookUrl?.trim() ? { discord_webhook_url: webhookUrl.trim() } : {},
  );
  if (status < 200 || status >= 300) throw new Error(data.error || data.status || `HTTP ${status}`);
  return { ok: Boolean(data.ok), status: data.status || "ok" };
}
