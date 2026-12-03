import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { createDefaultAlertDraft, evaluateAlertsOnPrice } from "./alert-engine";
import {
  ALERT_SOUND_PRESETS,
  ALERT_SOUND_STORAGE_KEY,
  DEFAULT_ALERT_SOUND_SETTINGS,
  loadAlertSoundSettings,
  playAlertSound,
  saveAlertSoundSettings,
} from "./alert-sound";
import {
  buildAlertPhonePayload,
  DEFAULT_ALERT_PHONE_CONFIG,
  dispatchAlertPhoneNotification,
  formatAlertPhoneText,
  isAlertPhoneConfigured,
  loadAlertPhoneConfig,
  PHONE_META_STORAGE_KEY,
  saveAlertPhoneConfig,
  type AlertPhoneConfig,
} from "./phone-alert";
import { AlertToastStack } from "../components/alert-toast-stack";
import { AlertsPanel } from "../components/alerts-panel";
import { AlertDialog } from "../components/alert-dialog";

if (typeof Element !== "undefined" && typeof Element.prototype.getAnimations !== "function") {
  Element.prototype.getAnimations = () => [];
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
});

function createMockAudioContext() {
  const started: number[] = [];
  const frequencies: number[] = [];

  class MockAudioContext {
    currentTime = 0;
    state = "running";
    destination = {};
    resume = vi.fn(async () => {});
    close = vi.fn(async () => {});
    createOscillator = vi.fn(() => ({
      type: "sine",
      frequency: {
        setValueAtTime: vi.fn((freq: number) => {
          frequencies.push(freq);
        }),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      start: vi.fn((when = 0) => {
        started.push(when);
      }),
      stop: vi.fn(),
    }));
    createGain = vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    }));
  }

  return {
    ctor: MockAudioContext as unknown as typeof AudioContext,
    started,
    frequencies,
  };
}

describe("Alert sound preferences, Web Audio synthesis, and AlertToastStack", () => {
  it("persists and reloads alert sound settings with preset & volume clamping", () => {
    expect(loadAlertSoundSettings()).toEqual(DEFAULT_ALERT_SOUND_SETTINGS);

    saveAlertSoundSettings({ enabled: false, preset: "radar", volume: 0.45 });
    expect(loadAlertSoundSettings()).toEqual({
      enabled: false,
      preset: "radar",
      volume: 0.45,
    });

    window.localStorage.setItem(
      ALERT_SOUND_STORAGE_KEY,
      JSON.stringify({ enabled: true, preset: "invalid_preset", volume: 2.5 }),
    );
    expect(loadAlertSoundSettings()).toEqual({
      enabled: true,
      preset: "chime",
      volume: 1,
    });
  });

  it("synthesizes all built-in presets via Web Audio API and respects mute/force flags", () => {
    for (const preset of ALERT_SOUND_PRESETS) {
      const mock = createMockAudioContext();
      const played = playAlertSound(
        { enabled: true, preset, volume: 0.8 },
        { audioContextCtor: mock.ctor },
      );
      expect(played).toBe(true);
      expect(mock.started.length).toBeGreaterThan(0);
      expect(mock.frequencies.length).toBeGreaterThan(0);
    }

    const mutedMock = createMockAudioContext();
    expect(
      playAlertSound(
        { enabled: false, preset: "chime", volume: 0.8 },
        { audioContextCtor: mutedMock.ctor },
      ),
    ).toBe(false);
    expect(mutedMock.started).toHaveLength(0);

    // Preview force flag overrides global mute
    expect(
      playAlertSound(
        { enabled: false, preset: "bell", volume: 0.8 },
        { force: true, audioContextCtor: mutedMock.ctor },
      ),
    ).toBe(true);
    expect(mutedMock.started.length).toBeGreaterThan(0);
  });

  it("renders AlertToastStack with click-to-focus, manual dismiss, and auto-dismiss timer", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const onFocusSymbol = vi.fn();

    render(
      <AlertToastStack
        toasts={[
          {
            id: "toast-1",
            symbol: "BTC/USD",
            conditionLabel: "Crossing Up",
            targetPrice: "96,000.00",
            triggerPrice: "96,042.50",
            triggeredAt: Date.parse("2026-12-02T19:30:00Z"),
            customMessage: "Breakout above 96k",
            autoDismissMs: 5000,
          },
        ]}
        onDismiss={onDismiss}
        onFocusSymbol={onFocusSymbol}
      />,
    );

    expect(screen.getByText("BTC/USD")).toBeTruthy();
    expect(screen.getByText("Crossing Up")).toBeTruthy();
    expect(screen.getByText("96,000.00")).toBeTruthy();
    expect(screen.getByText("96,042.50")).toBeTruthy();
    expect(screen.getByText("Breakout above 96k")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "BTC/USD" }));
    expect(onFocusSymbol).toHaveBeenCalledWith("BTC/USD");

    fireEvent.click(screen.getByRole("button", { name: "Dismiss BTC/USD alert toast" }));
    expect(onDismiss).toHaveBeenCalledWith("toast-1");

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onDismiss).toHaveBeenCalledTimes(2);
  });
});

describe("Phone push notification formatting, config persistence, and provider dispatch", () => {
  it("formats phone payloads cleanly and dispatches to ntfy, Pushover, Telegram, and Custom Webhook", async () => {
    const alert = createDefaultAlertDraft({
      symbol: "ETH/USD",
      timeframe: "5m",
      price: 3500,
      nowMs: 1_732_500_000_000,
    });
    alert.conditions[0].operator = "crossing_up";
    alert.message = "ETH reclaimed 3500";
    alert.notifications.phone = true;

    const evalRes = evaluateAlertsOnPrice({
      alerts: [alert],
      symbol: "ETH/USD",
      prevPrice: 3490,
      nextPrice: 3505.25,
      barTimeSec: 1_732_500_060,
      nowMs: 1_732_500_060_000,
    });
    expect(evalRes.triggered).toHaveLength(1);

    const payload = buildAlertPhonePayload(evalRes.alerts[0], evalRes.triggered[0], 2);
    const { title, body } = formatAlertPhoneText(payload);
    expect(title).toBe("ETH/USD Alert Triggered");
    expect(body).toContain("Condition: Crossing Up");
    expect(body).toContain("Target: 3,500.00");
    expect(body).toContain("Trigger: 3,505.25");
    expect(body).toContain("Message: ETH reclaimed 3500");

    // 1. ntfy
    const ntfyCalls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const mockFetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      ntfyCalls.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: String(init?.body ?? ""),
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const ntfyCfg: AlertPhoneConfig = {
      ...DEFAULT_ALERT_PHONE_CONFIG,
      enabled: true,
      provider: "ntfy",
      ntfy_topic: "allegedly-eth-topic",
      ntfy_token: "tk_secret",
    };
    expect(isAlertPhoneConfigured(ntfyCfg)).toBe(true);
    const ntfyRes = await dispatchAlertPhoneNotification(ntfyCfg, payload, {
      fetchImpl: mockFetch,
    });
    expect(ntfyRes.ok).toBe(true);
    expect(ntfyRes.provider).toBe("ntfy");
    expect(ntfyCalls[0].url).toBe("https://ntfy.sh/");
    expect(ntfyCalls[0].headers.Authorization).toBe("Bearer tk_secret");
    expect(ntfyCalls[0].body).toContain("allegedly-eth-topic");

    // 2. Pushover
    const poCfg: AlertPhoneConfig = {
      ...DEFAULT_ALERT_PHONE_CONFIG,
      enabled: true,
      provider: "pushover",
      pushover_app_token: "app_123",
      pushover_user_key: "usr_456",
      pushover_priority: 1,
      pushover_sound: "siren",
    };
    expect(isAlertPhoneConfigured(poCfg)).toBe(true);
    const poRes = await dispatchAlertPhoneNotification(poCfg, payload, { fetchImpl: mockFetch });
    expect(poRes.ok).toBe(true);
    expect(poRes.provider).toBe("pushover");
    expect(ntfyCalls[1].url).toBe("https://api.pushover.net/1/messages.json");
    expect(ntfyCalls[1].body).toContain("app_123");
    expect(ntfyCalls[1].body).toContain("siren");

    // 3. Telegram
    const tgCfg: AlertPhoneConfig = {
      ...DEFAULT_ALERT_PHONE_CONFIG,
      enabled: true,
      provider: "telegram",
      telegram_bot_token: "12345:BOT",
      telegram_chat_id: "777888",
    };
    expect(isAlertPhoneConfigured(tgCfg)).toBe(true);
    const tgRes = await dispatchAlertPhoneNotification(tgCfg, payload, { fetchImpl: mockFetch });
    expect(tgRes.ok).toBe(true);
    expect(tgRes.provider).toBe("telegram");
    expect(ntfyCalls[2].url).toBe("https://api.telegram.org/bot12345:BOT/sendMessage");
    expect(ntfyCalls[2].body).toContain("777888");

    // 4. Custom Webhook
    const whCfg: AlertPhoneConfig = {
      ...DEFAULT_ALERT_PHONE_CONFIG,
      enabled: true,
      provider: "webhook",
      webhook_url: "https://hooks.example.com/mobile",
      webhook_header_name: "X-Hook-Token",
      webhook_header_value: "hook-secret",
    };
    expect(isAlertPhoneConfigured(whCfg)).toBe(true);
    const whRes = await dispatchAlertPhoneNotification(whCfg, payload, { fetchImpl: mockFetch });
    expect(whRes.ok).toBe(true);
    expect(whRes.provider).toBe("webhook");
    expect(ntfyCalls[3].headers["X-Hook-Token"]).toBe("hook-secret");
    expect(ntfyCalls[3].body).toContain("ETH/USD Alert Triggered");
  });

  it("never stores phone secrets in localStorage while preserving non-secret metadata", async () => {
    const cfg: AlertPhoneConfig = {
      ...DEFAULT_ALERT_PHONE_CONFIG,
      enabled: true,
      provider: "ntfy",
      ntfy_topic: "my-private-topic",
      ntfy_token: "super-secret-token",
    };
    await saveAlertPhoneConfig(cfg);
    const storedRaw = window.localStorage.getItem(PHONE_META_STORAGE_KEY) ?? "";
    expect(storedRaw).toContain("my-private-topic");
    expect(storedRaw).not.toContain("super-secret-token");

    const loaded = await loadAlertPhoneConfig();
    expect(loaded.ntfy_topic).toBe("my-private-topic");
    expect(loaded.ntfy_token).toBe("super-secret-token");
  });
});

describe("AlertsPanel Sound & Phone UI and AlertDialog per-alert toggles", () => {
  it("supports Sound settings, Phone config/test feedback, and per-alert sound/phone toggles with 0 critical axe violations", async () => {
    const onChangeSound = vi.fn();
    const onTestSoundAndToast = vi.fn();
    const onSavePhone = vi.fn(async () => {});
    const onSendTestPhone = vi.fn(async () => ({
      ok: true,
      provider: "ntfy",
      message: "Phone alert pushed via ntfy (topic: desk-alerts)",
    }));
    const onSaveAlert = vi.fn();

    const draft = createDefaultAlertDraft({
      symbol: "BTC/USD",
      timeframe: "1m",
      price: 96000,
      nowMs: Date.parse("2026-12-02T19:00:00Z"),
    });

    const { container } = render(
      <div>
        <AlertsPanel
          activeSymbol="BTC/USD"
          alerts={[draft]}
          logs={[]}
          soundSettings={DEFAULT_ALERT_SOUND_SETTINGS}
          phoneConfig={DEFAULT_ALERT_PHONE_CONFIG}
          onChangeSoundSettings={onChangeSound}
          onTestSoundAndToast={onTestSoundAndToast}
          onSavePhoneConfig={onSavePhone}
          onSendTestPhone={onSendTestPhone}
          onCreateAlert={() => {}}
          onEditAlert={() => {}}
          onTogglePauseAlert={() => {}}
          onDeleteAlert={() => {}}
          onClearLogs={() => {}}
          onCollapse={() => {}}
        />
        <AlertDialog
          open={true}
          mode="create"
          initialAlert={draft}
          availableSymbols={["BTC/USD"]}
          phoneConfigured={true}
          phoneDestination="ntfy (desk-alerts)"
          soundSummary="Chime · 70%"
          onOpenChange={() => {}}
          onSave={onSaveAlert}
        />
      </div>,
    );

    // Sound tab controls
    fireEvent.click(screen.getByRole("tab", { name: "Sound" }));
    fireEvent.click(screen.getByLabelText("Alert chime preset"));
    fireEvent.click(screen.getByRole("option", { name: "Radar" }));
    expect(onChangeSound).toHaveBeenCalledWith(expect.objectContaining({ preset: "radar" }));
    fireEvent.change(screen.getByLabelText("Alert sound volume"), { target: { value: "50" } });
    expect(onChangeSound).toHaveBeenCalledWith(expect.objectContaining({ volume: 0.5 }));
    fireEvent.click(screen.getByRole("button", { name: "Test Sound & Toast" }));
    expect(onTestSoundAndToast).toHaveBeenCalledTimes(1);

    // Phone tab controls
    fireEvent.click(screen.getByRole("tab", { name: "Phone" }));
    fireEvent.change(screen.getByLabelText("Topic name (or full ntfy URL)"), {
      target: { value: "desk-alerts" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send Test Phone Alert" }));
    await waitFor(() => {
      expect(onSendTestPhone).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Phone alert pushed via ntfy/i)).toBeTruthy();
    });

    // Per-alert sound and phone toggles in AlertDialog
    fireEvent.click(screen.getByRole("button", { name: /App, Toasts, Sound, Phone, Email/i }));
    fireEvent.click(screen.getByRole("switch", { name: "Play alert sound" }));
    fireEvent.click(screen.getByRole("switch", { name: "Send phone push on alert cross" }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onSaveAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        notifications: expect.objectContaining({
          sound: false,
          phone: false,
        }),
      }),
    );

    const axeResults = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    const criticalOrSerious = axeResults.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(criticalOrSerious).toEqual([]);
  });
});
