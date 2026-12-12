import { isTauriRuntime, type TransportAdapter } from "@avalon/ipc-client";

export type LiveConnection = { url: string; token: string };
export const DEFAULT_LIVE_URL = "http://127.0.0.1:8766";
const LEGACY_DEFAULT_URL = "http://avalon-server:8766";
const URL_KEY = "avalon_live_url";

export type LiveEndpoint = "pause_all" | "parity" | "status" | "strategies" | "positions" | "trades" | "strategy" | "sql" | "restart" | "promote" | "rollback";
type RequestOptions = { strategy?: string; query?: Record<string, string>; body?: object };
export type LiveRequest = <T>(endpoint: LiveEndpoint, options?: RequestOptions) => Promise<T>;

function resolveLiveUrl(url: string | null) {
  return !url || url.replace(/\/$/, "") === LEGACY_DEFAULT_URL ? DEFAULT_LIVE_URL : url;
}

export function loadLiveConnection(): LiveConnection {
  try {
    return { url: resolveLiveUrl(localStorage.getItem(URL_KEY)), token: "" };
  } catch {
    return { url: DEFAULT_LIVE_URL, token: "" };
  }
}

export function saveLiveUrl(url: string) {
  try { localStorage.setItem(URL_KEY, url); } catch { /* Storage can be unavailable. */ }
}

export function parseLiveUrl(input: string) {
  const url = new URL(input.trim());
  if (!["http:", "https:"].includes(url.protocol) || url.pathname !== "/" ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("Enter an HTTP(S) origin without a path or credentials.");
  }
  return resolveLiveUrl(url.origin);
}

export function liveRequest(connection: LiveConnection, transport: TransportAdapter): LiveRequest {
  const origin = resolveLiveUrl(connection.url);
  return async (endpoint, options = {}) => {
    if (isTauriRuntime()) {
      return transport.invokeJson("live_desk_request", {
        origin, token: connection.token, endpoint, ...options,
      });
    }

    const strategyPath = `strategies/${encodeURIComponent(options.strategy ?? "")}`;
    const path = ({
      pause_all: "strategies/pause-all", parity: strategyPath + "/parity",
      strategy: strategyPath, restart: "service/restart", promote: "strategies/promote",
      rollback: strategyPath + "/rollback",
    } as Partial<Record<LiveEndpoint, string>>)[endpoint] ?? endpoint;
    const base = endpoint === "pause_all" || endpoint === "parity" ? "/api" : "/api/live";
    const url = new URL(`${base}/${path}`, origin);
    for (const [key, value] of Object.entries(options.query ?? {})) url.searchParams.set(key, value);
    const method = endpoint === "strategy" ? "PATCH" : endpoint === "pause_all" || endpoint === "rollback" || options.body ? "POST" : "GET";
    const headers: Record<string, string> = {};
    if (connection.token) headers.Authorization = `Bearer ${connection.token}`;
    if (options.body) headers["Content-Type"] = "application/json";
    const controller = new AbortController();
    const timeoutMs = endpoint === "promote" || endpoint === "rollback" ? 125_000
      : endpoint === "strategy" ? 70_000 : endpoint === "restart" || endpoint === "pause_all" ? 50_000 : 6000;
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { method, headers, redirect: "error", signal: controller.signal,
        body: options.body && JSON.stringify(options.body) });
      const data = await response.json();
      if (!response.ok) {
        const detail = data?.detail ?? data?.error;
        const explanation = typeof detail === "string" ? detail : `Compaq request failed (HTTP ${response.status}).`;
        const restored = explanation.includes("service recovery failed")
          ? "Previous strategy and config restored." : "Rolled back cleanly.";
        throw new Error(data?.rolled_back ? `${restored} ${explanation}` : explanation);
      }
      return data;
    } finally {
      clearTimeout(timeout);
    }
  };
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function duration(seconds: number | null | undefined) {
  if (seconds == null) return "—";
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export function price(value: number | null) {
  return value == null ? "—" : value.toLocaleString("en-US", { maximumFractionDigits: 6 });
}

export function signed(value: number | null, unit: string) {
  return value == null ? "—" : `${value > 0 ? "+" : ""}${value.toFixed(2)}${unit}`;
}

export function tone(value: number | null) {
  return value && value > 0 ? "ql-pass" : value && value < 0 ? "ql-fail" : "";
}

export function strategyName(id: string) {
  return ({
    amt_va_reclaim: "AMT Value Area Reclaim",
    vwap_ms_trend: "VWAP Market Structure Trend",
    composite_va_breakout_retest: "Composite VA Breakout & Retest",
    htf_va_breakout_retest: "HTF VA Breakout & Retest",
  } as Record<string, string>)[id] ?? id;
}
