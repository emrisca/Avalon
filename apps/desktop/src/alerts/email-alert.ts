import { isTauriRuntime } from "@allegedly/ipc-client";
import {
  ALERT_OPERATOR_LABELS,
  formatAlertPrice,
  type AlertLogEntry,
  type ChartAlert,
} from "./alert-engine";

export type EmailProviderKind = "resend" | "webhook" | "smtp";

export interface AlertEmailConfig {
  enabled: boolean;
  provider: EmailProviderKind;
  to_email: string;
  from_email: string;
  api_key: string;
  webhook_url: string;
  smtp_host: string;
  smtp_port: number;
  smtp_username: string;
  smtp_password: string;
  smtp_use_tls: boolean;
}

export interface AlertEmailPayload {
  symbol: string;
  condition: string;
  target_price: string;
  trigger_price: string;
  timestamp_iso: string;
  custom_message: string;
  is_test: boolean;
}

export interface AlertEmailSendResult {
  ok: boolean;
  provider: string;
  message: string;
}

export const DEFAULT_ALERT_EMAIL_CONFIG: AlertEmailConfig = {
  enabled: false,
  provider: "resend",
  to_email: "",
  from_email: "Allegedly Alerts <onboarding@resend.dev>",
  api_key: "",
  webhook_url: "",
  smtp_host: "",
  smtp_port: 587,
  smtp_username: "",
  smtp_password: "",
  smtp_use_tls: true,
};

const EMAIL_META_STORAGE_KEY = "allegedly.alert_email_meta.v1";
// In browser dev mode (outside Tauri), secrets live only in memory — never in localStorage.
let sessionSecrets: { api_key: string; smtp_password: string } = {
  api_key: "",
  smtp_password: "",
};

interface TauriInvokeGlobal {
  __TAURI_INTERNALS__?: {
    invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
}

function getTauriInvoke() {
  if (!isTauriRuntime()) return null;
  const invoke = (globalThis as unknown as TauriInvokeGlobal).__TAURI_INTERNALS__?.invoke;
  return typeof invoke === "function" ? invoke : null;
}

export function isAlertEmailConfigured(cfg: AlertEmailConfig): boolean {
  if (!cfg.enabled) return false;
  if (!cfg.to_email.trim().includes("@")) return false;
  if (cfg.provider === "resend") return cfg.api_key.trim().length > 0;
  if (cfg.provider === "webhook") return cfg.webhook_url.trim().length > 0;
  return cfg.smtp_host.trim().length > 0;
}

export async function loadAlertEmailConfig(): Promise<AlertEmailConfig> {
  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke) {
    try {
      const loaded = await tauriInvoke<AlertEmailConfig>("load_alert_email_config");
      return { ...DEFAULT_ALERT_EMAIL_CONFIG, ...loaded };
    } catch {
      // fall back to local metadata
    }
  }
  try {
    const raw = window.localStorage.getItem(EMAIL_META_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ALERT_EMAIL_CONFIG, ...sessionSecrets };
    const parsed = JSON.parse(raw) as Partial<AlertEmailConfig>;
    return {
      ...DEFAULT_ALERT_EMAIL_CONFIG,
      ...parsed,
      api_key: sessionSecrets.api_key,
      smtp_password: sessionSecrets.smtp_password,
    };
  } catch {
    return { ...DEFAULT_ALERT_EMAIL_CONFIG, ...sessionSecrets };
  }
}

export async function saveAlertEmailConfig(cfg: AlertEmailConfig): Promise<void> {
  sessionSecrets = {
    api_key: cfg.api_key,
    smtp_password: cfg.smtp_password,
  };
  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke) {
    await tauriInvoke<void>("save_alert_email_config", { payload: cfg });
  }
  // Persist non-secret metadata in localStorage for instant UI hydration
  try {
    const nonSecret = {
      enabled: cfg.enabled,
      provider: cfg.provider,
      to_email: cfg.to_email,
      from_email: cfg.from_email,
      webhook_url: cfg.webhook_url,
      smtp_host: cfg.smtp_host,
      smtp_port: cfg.smtp_port,
      smtp_username: cfg.smtp_username,
      smtp_use_tls: cfg.smtp_use_tls,
    };
    window.localStorage.setItem(EMAIL_META_STORAGE_KEY, JSON.stringify(nonSecret));
  } catch {
    // ignore storage errors
  }
}

export function formatAlertEmailText(payload: AlertEmailPayload): {
  subject: string;
  body: string;
} {
  const prefix = payload.is_test ? "[Allegedly Test Alert]" : "[Allegedly Alert]";
  const subject = `${prefix} ${payload.symbol} ${payload.condition} ${payload.target_price}`;
  const custom = payload.custom_message.trim() || "(none)";
  const body = [
    "Allegedly Price Alert Triggered",
    "================================",
    `Symbol:        ${payload.symbol}`,
    `Condition:     ${payload.condition}`,
    `Target Price:  ${payload.target_price}`,
    `Trigger Price: ${payload.trigger_price}`,
    `Timestamp:     ${payload.timestamp_iso}`,
    `Message:       ${custom}`,
  ].join("\n");
  return { subject, body };
}

export function buildAlertEmailPayload(
  alert: ChartAlert,
  logEntry: AlertLogEntry,
  decimals = 2,
): AlertEmailPayload {
  const firstCond = alert.conditions[0];
  const condition = firstCond
    ? (ALERT_OPERATOR_LABELS[firstCond.operator] ?? "Crossing")
    : "Crossing";
  const targetPrice =
    firstCond?.valueType === "value"
      ? formatAlertPrice(firstCond.value, decimals)
      : (firstCond?.targetSource ?? "N/A");
  return {
    symbol: logEntry.symbol,
    condition,
    target_price: targetPrice,
    trigger_price: formatAlertPrice(logEntry.price, decimals),
    timestamp_iso: new Date(logEntry.triggeredAt).toISOString(),
    custom_message: alert.message || logEntry.message,
    is_test: false,
  };
}

export async function dispatchAlertEmailNotification(
  config: AlertEmailConfig,
  payload: AlertEmailPayload,
  options?: { fetchImpl?: typeof fetch },
): Promise<AlertEmailSendResult> {
  if (!config.to_email.trim().includes("@")) {
    throw new Error("Invalid destination email address");
  }

  const tauriInvoke = options?.fetchImpl ? null : getTauriInvoke();
  if (tauriInvoke) {
    return await tauriInvoke<AlertEmailSendResult>("send_alert_email", {
      payload: { config, payload },
    });
  }

  const doFetch = options?.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") {
    throw new Error("HTTP fetch unavailable; run inside the desktop app for SMTP/email delivery");
  }

  const { subject, body } = formatAlertEmailText(payload);

  if (config.provider === "resend") {
    if (!config.api_key.trim()) {
      throw new Error("Resend API key is required");
    }
    const res = await doFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.api_key.trim()}`,
      },
      body: JSON.stringify({
        from: config.from_email.trim() || "Allegedly Alerts <onboarding@resend.dev>",
        to: [config.to_email.trim()],
        subject,
        text: body,
      }),
    });
    if (!res.ok) {
      throw new Error(`Resend API HTTP ${res.status}`);
    }
    return {
      ok: true,
      provider: "resend",
      message: `Email sent to ${config.to_email.trim()} via Resend`,
    };
  }

  if (config.provider === "webhook") {
    if (!config.webhook_url.trim()) {
      throw new Error("Webhook URL is required");
    }
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.api_key.trim()) {
      headers.Authorization = `Bearer ${config.api_key.trim()}`;
    }
    const res = await doFetch(config.webhook_url.trim(), {
      method: "POST",
      headers,
      body: JSON.stringify({
        to: config.to_email.trim(),
        from: config.from_email.trim(),
        subject,
        body,
        alert: payload,
      }),
    });
    if (!res.ok) {
      throw new Error(`Email webhook HTTP ${res.status}`);
    }
    return {
      ok: true,
      provider: "webhook",
      message: `Alert email dispatched to ${config.to_email.trim()} via webhook`,
    };
  }

  throw new Error(
    "Direct SMTP requires the Tauri desktop backend (switch to Resend/Webhook in browser mode or run the desktop app).",
  );
}
