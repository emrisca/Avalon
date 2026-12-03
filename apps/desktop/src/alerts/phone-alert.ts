import { isTauriRuntime } from "@allegedly/ipc-client";
import {
  ALERT_OPERATOR_LABELS,
  formatAlertPrice,
  type AlertLogEntry,
  type ChartAlert,
} from "./alert-engine";

export type PhoneProviderKind = "ntfy" | "pushover" | "telegram" | "webhook";

export interface AlertPhoneConfig {
  enabled: boolean;
  provider: PhoneProviderKind;
  ntfy_server_url: string;
  ntfy_topic: string;
  ntfy_token: string;
  pushover_app_token: string;
  pushover_user_key: string;
  pushover_priority: number;
  pushover_sound: string;
  telegram_bot_token: string;
  telegram_chat_id: string;
  webhook_url: string;
  webhook_header_name: string;
  webhook_header_value: string;
}

export interface AlertPhonePayload {
  symbol: string;
  condition: string;
  target_price: string;
  trigger_price: string;
  timestamp_iso: string;
  custom_message: string;
  is_test: boolean;
}

export interface AlertPhoneSendResult {
  ok: boolean;
  provider: string;
  message: string;
}

export const DEFAULT_NTFY_SERVER_URL = "https://ntfy.sh";

export const DEFAULT_ALERT_PHONE_CONFIG: AlertPhoneConfig = {
  enabled: false,
  provider: "ntfy",
  ntfy_server_url: DEFAULT_NTFY_SERVER_URL,
  ntfy_topic: "",
  ntfy_token: "",
  pushover_app_token: "",
  pushover_user_key: "",
  pushover_priority: 0,
  pushover_sound: "",
  telegram_bot_token: "",
  telegram_chat_id: "",
  webhook_url: "",
  webhook_header_name: "",
  webhook_header_value: "",
};

export const PHONE_META_STORAGE_KEY = "allegedly.alert_phone_meta.v1";

// In browser dev mode (outside Tauri), secrets live only in memory — never in localStorage.
let sessionPhoneSecrets = {
  ntfy_token: "",
  pushover_app_token: "",
  pushover_user_key: "",
  telegram_bot_token: "",
  webhook_header_value: "",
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

export function isAlertPhoneConfigured(cfg: AlertPhoneConfig): boolean {
  if (!cfg.enabled) return false;
  switch (cfg.provider) {
    case "ntfy":
      return cfg.ntfy_topic.trim().length > 0;
    case "pushover":
      return cfg.pushover_app_token.trim().length > 0 && cfg.pushover_user_key.trim().length > 0;
    case "telegram":
      return cfg.telegram_bot_token.trim().length > 0 && cfg.telegram_chat_id.trim().length > 0;
    case "webhook":
      return cfg.webhook_url.trim().length > 0;
    default:
      return false;
  }
}

export function getPhoneDestinationLabel(cfg: AlertPhoneConfig): string {
  switch (cfg.provider) {
    case "ntfy":
      return cfg.ntfy_topic.trim() ? `ntfy (${cfg.ntfy_topic.trim()})` : "ntfy";
    case "pushover":
      return "Pushover";
    case "telegram":
      return cfg.telegram_chat_id.trim()
        ? `Telegram (${cfg.telegram_chat_id.trim()})`
        : "Telegram";
    case "webhook":
      return "Custom Webhook";
  }
}

export async function loadAlertPhoneConfig(): Promise<AlertPhoneConfig> {
  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke) {
    try {
      const loaded = await tauriInvoke<AlertPhoneConfig>("load_alert_phone_config");
      return { ...DEFAULT_ALERT_PHONE_CONFIG, ...loaded };
    } catch {
      // fall back to local metadata
    }
  }
  try {
    const raw = window.localStorage.getItem(PHONE_META_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ALERT_PHONE_CONFIG, ...sessionPhoneSecrets };
    const parsed = JSON.parse(raw) as Partial<AlertPhoneConfig>;
    return {
      ...DEFAULT_ALERT_PHONE_CONFIG,
      ...parsed,
      ...sessionPhoneSecrets,
    };
  } catch {
    return { ...DEFAULT_ALERT_PHONE_CONFIG, ...sessionPhoneSecrets };
  }
}

export async function saveAlertPhoneConfig(cfg: AlertPhoneConfig): Promise<void> {
  sessionPhoneSecrets = {
    ntfy_token: cfg.ntfy_token,
    pushover_app_token: cfg.pushover_app_token,
    pushover_user_key: cfg.pushover_user_key,
    telegram_bot_token: cfg.telegram_bot_token,
    webhook_header_value: cfg.webhook_header_value,
  };
  const tauriInvoke = getTauriInvoke();
  if (tauriInvoke) {
    await tauriInvoke<void>("save_alert_phone_config", { payload: cfg });
  }
  // Persist non-secret metadata in localStorage for instant UI hydration
  try {
    const nonSecret = {
      enabled: cfg.enabled,
      provider: cfg.provider,
      ntfy_server_url: cfg.ntfy_server_url,
      ntfy_topic: cfg.ntfy_topic,
      pushover_priority: cfg.pushover_priority,
      pushover_sound: cfg.pushover_sound,
      telegram_chat_id: cfg.telegram_chat_id,
      webhook_url: cfg.webhook_url,
      webhook_header_name: cfg.webhook_header_name,
    };
    window.localStorage.setItem(PHONE_META_STORAGE_KEY, JSON.stringify(nonSecret));
  } catch {
    // ignore storage errors
  }
}

export function formatAlertPhoneText(payload: AlertPhonePayload): {
  title: string;
  body: string;
} {
  const title = payload.is_test
    ? `${payload.symbol} Alert Triggered (Test)`
    : `${payload.symbol} Alert Triggered`;
  const lines = [
    `Condition: ${payload.condition}`,
    `Target: ${payload.target_price}`,
    `Trigger: ${payload.trigger_price}`,
    `Time: ${payload.timestamp_iso}`,
  ];
  const custom = payload.custom_message.trim();
  if (custom) {
    lines.push(`Message: ${custom}`);
  }
  return { title, body: lines.join("\n") };
}

export function buildAlertPhonePayload(
  alert: ChartAlert,
  logEntry: AlertLogEntry,
  decimals = 2,
): AlertPhonePayload {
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

function resolveNtfyEndpoint(cfg: AlertPhoneConfig): { url: string; topic: string } {
  const rawTopic = cfg.ntfy_topic.trim();
  if (!rawTopic) {
    throw new Error("ntfy topic is required");
  }
  if (rawTopic.startsWith("http://") || rawTopic.startsWith("https://")) {
    const trimmed = rawTopic.replace(/\/+$/, "");
    const idx = trimmed.lastIndexOf("/");
    if (idx <= 8 || idx === trimmed.length - 1) {
      throw new Error("Invalid ntfy topic URL");
    }
    return {
      url: `${trimmed.slice(0, idx)}/`,
      topic: trimmed.slice(idx + 1),
    };
  }
  const server = (cfg.ntfy_server_url.trim() || DEFAULT_NTFY_SERVER_URL).replace(/\/+$/, "");
  const topic = rawTopic.replace(/^\/+|\/+$/g, "");
  if (!topic) {
    throw new Error("ntfy topic is required");
  }
  return { url: `${server}/`, topic };
}

export async function dispatchAlertPhoneNotification(
  config: AlertPhoneConfig,
  payload: AlertPhonePayload,
  options?: { fetchImpl?: typeof fetch },
): Promise<AlertPhoneSendResult> {
  const tauriInvoke = options?.fetchImpl ? null : getTauriInvoke();
  if (tauriInvoke) {
    return await tauriInvoke<AlertPhoneSendResult>("send_alert_phone", {
      payload: { config, payload },
    });
  }

  const doFetch = options?.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") {
    throw new Error("HTTP fetch unavailable; run inside the desktop app for phone push delivery");
  }

  const { title, body } = formatAlertPhoneText(payload);

  if (config.provider === "ntfy") {
    const { url, topic } = resolveNtfyEndpoint(config);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (config.ntfy_token.trim()) {
      headers.Authorization = `Bearer ${config.ntfy_token.trim()}`;
    }
    const res = await doFetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        topic,
        title,
        message: body,
        priority: 4,
        tags: ["bell"],
      }),
    });
    if (!res.ok) {
      throw new Error(`ntfy HTTP ${res.status}`);
    }
    return {
      ok: true,
      provider: "ntfy",
      message: `Phone alert pushed via ntfy (topic: ${topic})`,
    };
  }

  if (config.provider === "pushover") {
    if (!config.pushover_app_token.trim()) {
      throw new Error("Pushover App Token is required");
    }
    if (!config.pushover_user_key.trim()) {
      throw new Error("Pushover User Key is required");
    }
    const bodyObj: Record<string, unknown> = {
      token: config.pushover_app_token.trim(),
      user: config.pushover_user_key.trim(),
      title,
      message: body,
      priority: Math.max(-2, Math.min(1, Math.round(config.pushover_priority || 0))),
    };
    if (config.pushover_sound.trim()) {
      bodyObj.sound = config.pushover_sound.trim();
    }
    const res = await doFetch("https://api.pushover.net/1/messages.json", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bodyObj),
    });
    if (!res.ok) {
      throw new Error(`Pushover HTTP ${res.status}`);
    }
    return {
      ok: true,
      provider: "pushover",
      message: "Phone alert pushed via Pushover",
    };
  }

  if (config.provider === "telegram") {
    const botToken = config.telegram_bot_token.trim();
    const chatId = config.telegram_chat_id.trim();
    if (!botToken) throw new Error("Telegram Bot Token is required");
    if (!chatId) throw new Error("Telegram Chat ID is required");
    const res = await doFetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: `${title}\n\n${body}`,
      }),
    });
    if (!res.ok) {
      throw new Error(`Telegram HTTP ${res.status}`);
    }
    return {
      ok: true,
      provider: "telegram",
      message: `Phone alert sent via Telegram (chat: ${chatId})`,
    };
  }

  if (!config.webhook_url.trim()) {
    throw new Error("Webhook URL is required");
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.webhook_header_value.trim()) {
    const headerName = config.webhook_header_name.trim() || "Authorization";
    headers[headerName] = config.webhook_header_value.trim();
  }
  const res = await doFetch(config.webhook_url.trim(), {
    method: "POST",
    headers,
    body: JSON.stringify({
      title,
      body,
      content: `**${title}**\n${body}`,
      text: `${title}\n${body}`,
      value1: payload.symbol,
      value2: `${payload.condition} ${payload.target_price} (trigger ${payload.trigger_price})`,
      value3: payload.custom_message,
      alert: payload,
    }),
  });
  if (!res.ok) {
    throw new Error(`Phone webhook HTTP ${res.status}`);
  }
  return {
    ok: true,
    provider: "webhook",
    message: "Phone alert dispatched via custom webhook",
  };
}
