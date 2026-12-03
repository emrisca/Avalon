import { describe, expect, it, vi } from "vitest";
import {
  createDefaultAlertDraft,
  evaluateAlertsOnPrice,
} from "./alert-engine";
import {
  buildAlertEmailPayload,
  DEFAULT_ALERT_EMAIL_CONFIG,
  dispatchAlertEmailNotification,
  formatAlertEmailText,
  isAlertEmailConfigured,
  type AlertEmailConfig,
} from "./email-alert";

describe("Alert crossing engine & email-on-cross dispatch", () => {
  it("evaluates crossing, builds email payload with all required fields, and dispatches via Resend mock", async () => {
    const alert = createDefaultAlertDraft({
      symbol: "BTC/USD",
      timeframe: "1m",
      price: 96000,
      nowMs: 1_732_500_000_000,
    });
    alert.conditions[0].operator = "crossing_up";
    alert.trigger = "only_once";
    alert.message = "BTC broke above 96k resistance";
    alert.notifications.email = true;

    const evalRes = evaluateAlertsOnPrice({
      alerts: [alert],
      symbol: "BTC/USD",
      prevPrice: 95950,
      nextPrice: 96025.5,
      barTimeSec: 1_732_500_060,
      nowMs: 1_732_500_060_000,
    });
    expect(evalRes.triggered).toHaveLength(1);
    expect(evalRes.alerts[0].status).toBe("triggered");

    const payload = buildAlertEmailPayload(evalRes.alerts[0], evalRes.triggered[0], 2);
    const { subject, body } = formatAlertEmailText(payload);
    expect(subject).toContain("BTC/USD");
    expect(subject).toContain("Crossing Up");
    expect(subject).toContain("96,000.00");
    expect(body).toContain("Symbol:        BTC/USD");
    expect(body).toContain("Condition:     Crossing Up");
    expect(body).toContain("Target Price:  96,000.00");
    expect(body).toContain("Trigger Price: 96,025.50");
    expect(body).toContain("Message:       BTC broke above 96k resistance");

    const cfg: AlertEmailConfig = {
      ...DEFAULT_ALERT_EMAIL_CONFIG,
      enabled: true,
      provider: "resend",
      to_email: "trader@example.com",
      api_key: "re_mock_secret",
    };
    expect(isAlertEmailConfigured(cfg)).toBe(true);

    let capturedBody = "";
    let capturedAuth = "";
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedAuth = headers.Authorization ?? "";
      capturedBody = String(init?.body ?? "");
      return new Response(JSON.stringify({ id: "em_test" }), { status: 200 });
    }) as unknown as typeof fetch;

    const res = await dispatchAlertEmailNotification(cfg, payload, { fetchImpl: mockFetch });
    expect(res.ok).toBe(true);
    expect(res.provider).toBe("resend");
    expect(capturedAuth).toBe("Bearer re_mock_secret");
    expect(capturedBody).toContain("trader@example.com");
    expect(capturedBody).toContain("BTC broke above 96k resistance");
  });

  it("dispatches webhook email notifications and rejects invalid email addresses", async () => {
    const badCfg: AlertEmailConfig = {
      ...DEFAULT_ALERT_EMAIL_CONFIG,
      enabled: true,
      provider: "webhook",
      to_email: "not-an-email",
      webhook_url: "https://hooks.example.com/email",
    };
    await expect(
      dispatchAlertEmailNotification(
        badCfg,
        {
          symbol: "ETH/USD",
          condition: "Crossing Down",
          target_price: "3,400.00",
          trigger_price: "3,395.00",
          timestamp_iso: "2026-12-02T18:00:00.000Z",
          custom_message: "Test",
          is_test: true,
        },
        { fetchImpl: vi.fn() as unknown as typeof fetch },
      ),
    ).rejects.toThrow("Invalid destination email address");

    const webhookCfg: AlertEmailConfig = {
      ...badCfg,
      to_email: "alerts@example.com",
    };
    const mockFetch = vi.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
    const res = await dispatchAlertEmailNotification(
      webhookCfg,
      {
        symbol: "ETH/USD",
        condition: "Crossing Down",
        target_price: "3,400.00",
        trigger_price: "3,395.00",
        timestamp_iso: "2026-12-02T18:00:00.000Z",
        custom_message: "ETH crossed below 3400",
        is_test: false,
      },
      { fetchImpl: mockFetch },
    );
    expect(res.ok).toBe(true);
    expect(res.provider).toBe("webhook");
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});
