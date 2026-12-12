export const MCPT_URL = "http://127.0.0.1:8765";

export async function mcptRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(MCPT_URL + path, { ...options, signal: controller.signal });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(typeof body?.detail === "string" ? body.detail : `MCPT request failed (HTTP ${response.status}).`);
    }
    return response.status === 204 ? undefined as T : await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

export function mcptPost<T>(path: string, body?: object): Promise<T> {
  return mcptRequest<T>(path, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  } : { method: "POST" });
}

export function formatNumber(value: number | null | undefined, digits = 3) {
  return value === null ? "∞" : value?.toFixed(digits) ?? "—";
}

export function formatPercent(value: number | undefined, digits = 1) {
  return value === undefined ? "—" : `${(value * 100).toFixed(digits)}%`;
}

export function pTone(value: number) {
  return value <= 0.05 ? "pass" : "fail";
}

export function utcDate(ts: string) {
  return ts.slice(0, 10);
}
