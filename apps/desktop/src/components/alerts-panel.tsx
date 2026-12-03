import { useEffect, useState } from "react";
import { SettingsCogIcon, UiButton, UiInput, UiSelect, UiSwitch } from "@allegedly/ui-chrome";
import {
  ALERT_TRIGGER_LABELS,
  formatAlertConditionSummary,
  formatAlertPrice,
  getAlertPrimaryPrice,
  type AlertLogEntry,
  type ChartAlert,
} from "../alerts/alert-engine";
import {
  DEFAULT_ALERT_EMAIL_CONFIG,
  isAlertEmailConfigured,
  type AlertEmailConfig,
  type AlertEmailSendResult,
  type EmailProviderKind,
} from "../alerts/email-alert";
import {
  DEFAULT_ALERT_PHONE_CONFIG,
  isAlertPhoneConfigured,
  type AlertPhoneConfig,
  type AlertPhoneSendResult,
  type PhoneProviderKind,
} from "../alerts/phone-alert";
import {
  ALERT_SOUND_PRESETS,
  ALERT_SOUND_PRESET_LABELS,
  DEFAULT_ALERT_SOUND_SETTINGS,
  type AlertSoundPreset,
  type AlertSoundSettings,
} from "../alerts/alert-sound";

export type AlertsPanelSubTab = "alerts" | "log" | "sound" | "phone" | "email";

export interface AlertsPanelProps {
  activeSymbol: string;
  alerts: readonly ChartAlert[];
  logs: readonly AlertLogEntry[];
  emailConfig?: AlertEmailConfig;
  phoneConfig?: AlertPhoneConfig;
  soundSettings?: AlertSoundSettings;
  initialSubTab?: AlertsPanelSubTab;
  onSaveEmailConfig?: (cfg: AlertEmailConfig) => Promise<void> | void;
  onSendTestEmail?: (cfg: AlertEmailConfig) => Promise<AlertEmailSendResult>;
  onSavePhoneConfig?: (cfg: AlertPhoneConfig) => Promise<void> | void;
  onSendTestPhone?: (cfg: AlertPhoneConfig) => Promise<AlertPhoneSendResult>;
  onChangeSoundSettings?: (settings: AlertSoundSettings) => void;
  onTestSoundAndToast?: (settings: AlertSoundSettings) => void;
  onCreateAlert: () => void;
  onEditAlert: (alert: ChartAlert) => void;
  onTogglePauseAlert: (alertId: string) => void;
  onDeleteAlert: (alertId: string) => void;
  onClearLogs: () => void;
  onSelectSymbol?: (symbol: string) => void;
  onCollapse: () => void;
}

function formatLogTime(ts: number): string {
  const dt = new Date(ts);
  return dt.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

const PHONE_PROVIDER_HINTS: Record<PhoneProviderKind, string> = {
  ntfy: "Install the free ntfy app on iOS/Android and subscribe to the topic name below for instant push alerts.",
  pushover: "Create an app token at pushover.net and paste your Pushover User Key for native iOS/Android push.",
  telegram: "Create a bot via @BotFather for the Bot Token, then message your bot and enter your numeric Chat ID.",
  webhook: "POSTs JSON (compatible with Discord, Slack, IFTTT, Pushcut, or any custom webhook endpoint).",
};

export function AlertsPanel({
  activeSymbol,
  alerts,
  logs,
  emailConfig = DEFAULT_ALERT_EMAIL_CONFIG,
  phoneConfig = DEFAULT_ALERT_PHONE_CONFIG,
  soundSettings = DEFAULT_ALERT_SOUND_SETTINGS,
  initialSubTab = "alerts",
  onSaveEmailConfig,
  onSendTestEmail,
  onSavePhoneConfig,
  onSendTestPhone,
  onChangeSoundSettings,
  onTestSoundAndToast,
  onCreateAlert,
  onEditAlert,
  onTogglePauseAlert,
  onDeleteAlert,
  onClearLogs,
  onSelectSymbol,
  onCollapse,
}: AlertsPanelProps) {
  const [subTab, setSubTab] = useState<AlertsPanelSubTab>(initialSubTab);
  const [filterMode, setFilterMode] = useState<"all" | "active" | "symbol">("all");
  const [emailDraft, setEmailDraft] = useState<AlertEmailConfig>(emailConfig);
  const [savingEmail, setSavingEmail] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [phoneDraft, setPhoneDraft] = useState<AlertPhoneConfig>(phoneConfig);
  const [savingPhone, setSavingPhone] = useState(false);
  const [testingPhone, setTestingPhone] = useState(false);
  const [phoneFeedback, setPhoneFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setEmailDraft(emailConfig);
  }, [emailConfig]);

  useEffect(() => {
    setPhoneDraft(phoneConfig);
  }, [phoneConfig]);

  const filteredAlerts = alerts.filter((al) => {
    if (filterMode === "active") return al.status === "active";
    if (filterMode === "symbol") return al.symbol === activeSymbol;
    return true;
  });

  const activeCount = alerts.filter((a) => a.status === "active").length;
  const emailReady = isAlertEmailConfigured(emailConfig);
  const phoneReady = isAlertPhoneConfigured(phoneConfig);

  const handleSavePhone = async () => {
    if (!onSavePhoneConfig) return;
    setSavingPhone(true);
    setPhoneFeedback(null);
    try {
      await onSavePhoneConfig(phoneDraft);
      setPhoneFeedback({ kind: "success", text: "Phone alert settings saved locally." });
    } catch (err) {
      setPhoneFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingPhone(false);
    }
  };

  const handleSendTestPhone = async () => {
    if (!onSendTestPhone) return;
    setTestingPhone(true);
    setPhoneFeedback(null);
    try {
      const res = await onSendTestPhone(phoneDraft);
      setPhoneFeedback({
        kind: "success",
        text: res.message || "Test phone alert sent successfully.",
      });
    } catch (err) {
      setPhoneFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingPhone(false);
    }
  };

  const handleSaveEmail = async () => {
    if (!onSaveEmailConfig) return;
    setSavingEmail(true);
    setEmailFeedback(null);
    try {
      await onSaveEmailConfig(emailDraft);
      setEmailFeedback({ kind: "success", text: "Email alert settings saved locally." });
    } catch (err) {
      setEmailFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingEmail(false);
    }
  };

  const handleSendTest = async () => {
    if (!onSendTestEmail) return;
    setTestingEmail(true);
    setEmailFeedback(null);
    try {
      const res = await onSendTestEmail(emailDraft);
      setEmailFeedback({ kind: "success", text: res.message || "Test email sent successfully." });
    } catch (err) {
      setEmailFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTestingEmail(false);
    }
  };

  return (
    <section
      aria-label="Alerts manager"
      className="flex h-full flex-col bg-[var(--app-chrome-bg,#131722)] text-[var(--app-text,#d1d4dc)]"
    >
      {/* Header */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--app-border,#2a2e39)] px-3">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-[var(--app-text-strong,#f0f3fa)]">
            Alerts
          </span>
          {activeCount > 0 && (
            <span className="rounded bg-[var(--app-active-bg,#262933)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--app-text-strong,#e4e4e7)]">
              {activeCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Create alert"
            aria-label="Create alert"
            onClick={onCreateAlert}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--app-text,#d1d4dc)] hover:bg-[var(--app-hover-bg,#1f222a)] hover:text-[var(--app-text-strong,#ffffff)]"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M8 3.5v9M3.5 8h9" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="Close alerts panel"
            onClick={onCollapse}
            className="flex h-7 w-7 items-center justify-center rounded text-[var(--app-muted,#787b86)] hover:bg-[var(--app-hover-bg,#1f222a)] hover:text-[var(--app-text-strong,#f0f3fa)]"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* Sub-tabs: Alerts | Log | Sound | Phone | Email */}
      <div
        role="tablist"
        aria-label="Alerts views"
        className="flex shrink-0 items-center gap-3 overflow-x-auto border-b border-[var(--app-border,#2a2e39)] px-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "alerts"}
          onClick={() => setSubTab("alerts")}
          className={`relative shrink-0 py-2 text-[12px] font-medium transition-colors ${
            subTab === "alerts"
              ? "text-[var(--app-text-strong,#f0f3fa)]"
              : "text-[var(--app-muted,#787b86)] hover:text-[var(--app-text-strong,#d1d4dc)]"
          }`}
        >
          Alerts
          {subTab === "alerts" && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-t bg-[var(--app-accent,#f0f3fa)]" />
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "log"}
          onClick={() => setSubTab("log")}
          className={`relative flex shrink-0 items-center gap-1 py-2 text-[12px] font-medium transition-colors ${
            subTab === "log"
              ? "text-[var(--app-text-strong,#f0f3fa)]"
              : "text-[var(--app-muted,#787b86)] hover:text-[var(--app-text-strong,#d1d4dc)]"
          }`}
        >
          <span>Log</span>
          {logs.length > 0 && (
            <span className="rounded bg-[var(--app-active-bg,#262933)] px-1 font-mono text-[10px] text-[var(--app-text,#9598a1)]">
              {logs.length}
            </span>
          )}
          {subTab === "log" && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-t bg-[var(--app-accent,#f0f3fa)]" />
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "sound"}
          onClick={() => setSubTab("sound")}
          className={`relative flex shrink-0 items-center gap-1 py-2 text-[12px] font-medium transition-colors ${
            subTab === "sound"
              ? "text-[var(--app-text-strong,#f0f3fa)]"
              : "text-[var(--app-muted,#787b86)] hover:text-[var(--app-text-strong,#d1d4dc)]"
          }`}
        >
          <span>Sound</span>
          <span
            className={`h-1.5 w-1.5 rounded-full ${soundSettings.enabled ? "bg-emerald-500" : "bg-[var(--app-muted,#6b7280)]"}`}
            title={soundSettings.enabled ? "Alert sound enabled" : "Alert sound muted"}
          />
          {subTab === "sound" && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-t bg-[var(--app-accent,#f0f3fa)]" />
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "phone"}
          onClick={() => setSubTab("phone")}
          className={`relative flex shrink-0 items-center gap-1 py-2 text-[12px] font-medium transition-colors ${
            subTab === "phone"
              ? "text-[var(--app-text-strong,#f0f3fa)]"
              : "text-[var(--app-muted,#787b86)] hover:text-[var(--app-text-strong,#d1d4dc)]"
          }`}
        >
          <span>Phone</span>
          <span
            className={`h-1.5 w-1.5 rounded-full ${phoneReady ? "bg-emerald-500" : "bg-[var(--app-muted,#6b7280)]"}`}
            title={phoneReady ? "Phone alerts active" : "Phone alerts not configured"}
          />
          {subTab === "phone" && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-t bg-[var(--app-accent,#f0f3fa)]" />
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "email"}
          onClick={() => setSubTab("email")}
          className={`relative flex shrink-0 items-center gap-1 py-2 text-[12px] font-medium transition-colors ${
            subTab === "email"
              ? "text-[var(--app-text-strong,#f0f3fa)]"
              : "text-[var(--app-muted,#787b86)] hover:text-[var(--app-text-strong,#d1d4dc)]"
          }`}
        >
          <span>Email</span>
          <span
            className={`h-1.5 w-1.5 rounded-full ${emailReady ? "bg-emerald-500" : "bg-[var(--app-muted,#6b7280)]"}`}
            title={emailReady ? "Email alerts active" : "Email alerts not configured"}
          />
          {subTab === "email" && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-t bg-[var(--app-accent,#f0f3fa)]" />
          )}
        </button>
      </div>

      {subTab === "alerts" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Filters */}
          <div className="flex shrink-0 items-center gap-1 border-b border-[var(--app-border,#2a2e39)] px-3 py-2">
            {(
              [
                { id: "all", label: "All" },
                { id: "active", label: "Active" },
                { id: "symbol", label: activeSymbol },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  filterMode === f.id
                    ? "bg-[var(--app-active-bg,#262933)] text-[var(--app-text-strong,#f0f3fa)]"
                    : "text-[var(--app-muted,#787b86)] hover:bg-[var(--app-hover-bg,#1f222a)] hover:text-[var(--app-text-strong,#d1d4dc)]"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Alerts list */}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            {filteredAlerts.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 px-4 py-10 text-center">
                <div className="text-[12px] text-[var(--app-muted,#787b86)]">
                  {alerts.length === 0
                    ? "No alerts yet. Add one from the toolbar, right-click chart menu, or below."
                    : "No alerts match this filter."}
                </div>
                <UiButton type="button" variant="secondary" size="sm" onClick={onCreateAlert}>
                  + Create alert
                </UiButton>
              </div>
            ) : (
              <div className="space-y-1">
                {filteredAlerts.map((al) => {
                  const statusDot =
                    al.status === "active"
                      ? "bg-emerald-500"
                      : al.status === "triggered"
                        ? "bg-amber-500"
                        : "bg-[var(--app-muted,#6b7280)]";
                  const summary = al.message || formatAlertConditionSummary(al.symbol, al.conditions);
                  const targetPrice = getAlertPrimaryPrice(al);
                  return (
                    <div
                      key={al.id}
                      onDoubleClick={() => onEditAlert(al)}
                      className="group rounded-md border border-transparent px-3 py-2.5 transition-colors hover:border-[var(--app-border,#2a2e39)] hover:bg-[var(--app-panel-bg,#181c27)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectSymbol?.(al.symbol)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-[12px] font-medium text-[var(--app-text-strong,#f0f3fa)]">
                              {summary}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--app-muted,#868c9b)]">
                            <span className="inline-flex items-center gap-1">
                              <span className={`h-1.5 w-1.5 rounded-full ${statusDot}`} />
                              <span className="capitalize">{al.status}</span>
                            </span>
                            <span>·</span>
                            <span className="font-mono font-medium text-[var(--app-text,#d1d4dc)]">{al.symbol}</span>
                            {targetPrice !== null && (
                              <>
                                <span>·</span>
                                <span className="font-mono">{formatAlertPrice(targetPrice)}</span>
                              </>
                            )}
                            <span>·</span>
                            <span>{ALERT_TRIGGER_LABELS[al.trigger]}</span>
                            {al.notifications.phone && (
                              <>
                                <span>·</span>
                                <span className="rounded bg-emerald-500/15 px-1 text-[9px] font-medium text-emerald-500">
                                  Phone
                                </span>
                              </>
                            )}
                            {al.notifications.email && (
                              <>
                                <span>·</span>
                                <span className="rounded bg-[#2962ff]/15 px-1 text-[9px] font-medium text-[#2962ff]">
                                  Email
                                </span>
                              </>
                            )}
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                          <button
                            type="button"
                            title={al.status === "active" ? "Pause alert" : "Resume alert"}
                            aria-label={al.status === "active" ? `Pause ${al.name}` : `Resume ${al.name}`}
                            onClick={() => onTogglePauseAlert(al.id)}
                            className="flex h-6 w-6 items-center justify-center rounded text-[var(--app-muted,#9598a1)] hover:bg-[var(--app-hover-bg,#1f222a)] hover:text-[var(--app-text-strong,#ffffff)]"
                          >
                            {al.status === "active" ? (
                              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor">
                                <rect x="4" y="3.5" width="2.5" height="9" rx="0.5" />
                                <rect x="9.5" y="3.5" width="2.5" height="9" rx="0.5" />
                              </svg>
                            ) : (
                              <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor">
                                <path d="M5 3.5v9l7.5-4.5L5 3.5z" />
                              </svg>
                            )}
                          </button>
                          <button
                            type="button"
                            title="Edit alert"
                            aria-label={`Edit ${al.name}`}
                            onClick={() => onEditAlert(al)}
                            className="flex h-6 w-6 items-center justify-center rounded text-[var(--app-muted,#9598a1)] hover:bg-[var(--app-hover-bg,#1f222a)] hover:text-[var(--app-text-strong,#ffffff)]"
                          >
                            <SettingsCogIcon className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete alert"
                            aria-label={`Delete ${al.name}`}
                            onClick={() => onDeleteAlert(al.id)}
                            className="flex h-6 w-6 items-center justify-center rounded text-[var(--app-muted,#9598a1)] hover:bg-[var(--app-hover-bg,#1f222a)] hover:text-rose-500"
                          >
                            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.4">
                              <path d="M3.5 4.5h9M6 4.5V3.2h4v1.3M5 4.5l.6 8h4.8l.6-8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : subTab === "log" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {logs.length > 0 && (
            <div className="flex shrink-0 items-center justify-end border-b border-[var(--app-border,#2a2e39)] px-3 py-1.5">
              <button
                type="button"
                onClick={onClearLogs}
                className="text-[11px] text-[var(--app-muted,#868c9b)] hover:text-[var(--app-text-strong,#f0f3fa)]"
              >
                Clear log
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            {logs.length === 0 ? (
              <div className="px-4 py-10 text-center text-[12px] text-[var(--app-muted,#787b86)]">
                No triggered alerts recorded yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {logs.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#181c27)] px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-amber-500">{entry.symbol}</span>
                      <span className="font-mono text-[10px] text-[var(--app-muted,#787b86)]">
                        {formatLogTime(entry.triggeredAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[12px] text-[var(--app-text-strong,#e6e8ee)]">
                      {entry.message}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[var(--app-muted,#868c9b)]">
                      <span>Trigger: {formatAlertPrice(entry.price)}</span>
                      <span>·</span>
                      <span>{entry.timeframe}</span>
                      {entry.phoneStatus === "sent" && (
                        <span className="rounded bg-emerald-500/15 px-1 text-[9px] font-semibold text-emerald-500">
                          Phone sent
                        </span>
                      )}
                      {entry.phoneStatus === "failed" && (
                        <span
                          title={entry.phoneNote}
                          className="rounded bg-rose-500/15 px-1 text-[9px] font-semibold text-rose-500"
                        >
                          Phone failed
                        </span>
                      )}
                      {entry.emailStatus === "sent" && (
                        <span className="rounded bg-emerald-500/15 px-1 text-[9px] font-semibold text-emerald-500">
                          Email sent
                        </span>
                      )}
                      {entry.emailStatus === "failed" && (
                        <span
                          title={entry.emailNote}
                          className="rounded bg-rose-500/15 px-1 text-[9px] font-semibold text-rose-500"
                        >
                          Email failed
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : subTab === "sound" ? (
        /* Alert Sound & Toast Preferences */
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 text-[12px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#181c27)] px-3 py-2.5">
              <div>
                <div className="text-[12px] font-medium text-[var(--app-text-strong,#f0f3fa)]">
                  Alert sound on trigger
                </div>
                <div className="text-[10px] text-[var(--app-muted,#868c9b)]">
                  Synthesized offline via Web Audio API.
                </div>
              </div>
              <UiSwitch
                size="sm"
                aria-label="Enable alert sound"
                checked={soundSettings.enabled}
                onCheckedChange={(checked) =>
                  onChangeSoundSettings?.({ ...soundSettings, enabled: checked })
                }
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="alert-sound-preset-select"
                className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
              >
                Alert chime preset
              </label>
              <UiSelect
                id="alert-sound-preset-select"
                aria-label="Alert chime preset"
                value={soundSettings.preset}
                onChange={(e) =>
                  onChangeSoundSettings?.({
                    ...soundSettings,
                    preset: e.target.value as AlertSoundPreset,
                  })
                }
                className="w-full"
              >
                {ALERT_SOUND_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {ALERT_SOUND_PRESET_LABELS[preset]}
                  </option>
                ))}
              </UiSelect>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <label
                  htmlFor="alert-sound-volume-slider"
                  className="font-medium text-[var(--app-muted,#868c9b)]"
                >
                  Volume
                </label>
                <span className="font-mono text-[11px] font-semibold text-[var(--app-text-strong,#f0f3fa)]">
                  {Math.round(soundSettings.volume * 100)}%
                </span>
              </div>
              <input
                id="alert-sound-volume-slider"
                aria-label="Alert sound volume"
                type="range"
                min={0}
                max={100}
                step={5}
                value={Math.round(soundSettings.volume * 100)}
                onChange={(e) =>
                  onChangeSoundSettings?.({
                    ...soundSettings,
                    volume: Math.max(0, Math.min(1, Number(e.target.value) / 100)),
                  })
                }
                className="h-1.5 w-full cursor-pointer accent-[var(--app-accent,#2962ff)]"
              />
            </div>

            <div className="pt-1">
              <UiButton
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onTestSoundAndToast?.(soundSettings)}
                className="w-full"
              >
                Test Sound &amp; Toast
              </UiButton>
            </div>
          </div>
        </div>
      ) : subTab === "phone" ? (
        /* Phone Push Notifications Settings */
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 text-[12px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#181c27)] px-3 py-2.5">
              <div>
                <div className="text-[12px] font-medium text-[var(--app-text-strong,#f0f3fa)]">
                  Phone push on alert cross
                </div>
                <div className="text-[10px] text-[var(--app-muted,#868c9b)]">
                  Stored locally on your machine — never committed.
                </div>
              </div>
              <UiSwitch
                size="sm"
                aria-label="Enable phone push notifications on alert cross"
                checked={phoneDraft.enabled}
                onCheckedChange={(checked) =>
                  setPhoneDraft((prev) => ({ ...prev, enabled: checked }))
                }
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="phone-provider-select"
                className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
              >
                Phone push provider
              </label>
              <UiSelect
                id="phone-provider-select"
                aria-label="Phone push provider"
                value={phoneDraft.provider}
                onChange={(e) =>
                  setPhoneDraft((prev) => ({
                    ...prev,
                    provider: e.target.value as PhoneProviderKind,
                  }))
                }
                className="w-full"
              >
                <option value="ntfy">ntfy (iOS / Android — free)</option>
                <option value="pushover">Pushover (iOS / Android)</option>
                <option value="telegram">Telegram Bot</option>
                <option value="webhook">Custom Webhook</option>
              </UiSelect>
              <p className="text-[10px] leading-relaxed text-[var(--app-muted,#868c9b)]">
                {PHONE_PROVIDER_HINTS[phoneDraft.provider]}
              </p>
            </div>

            {phoneDraft.provider === "ntfy" && (
              <>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-ntfy-topic"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    Topic name (or full ntfy URL)
                  </label>
                  <UiInput
                    id="phone-ntfy-topic"
                    placeholder="my-allegedly-alerts-9f2a"
                    value={phoneDraft.ntfy_topic}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({ ...prev, ntfy_topic: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-ntfy-server"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    Server URL
                  </label>
                  <UiInput
                    id="phone-ntfy-server"
                    type="url"
                    placeholder="https://ntfy.sh"
                    value={phoneDraft.ntfy_server_url}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({ ...prev, ntfy_server_url: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-ntfy-token"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    Bearer Token (optional)
                  </label>
                  <UiInput
                    id="phone-ntfy-token"
                    type="password"
                    placeholder="tk_xxxxxxxx (for private topics)"
                    value={phoneDraft.ntfy_token}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({ ...prev, ntfy_token: e.target.value }))
                    }
                  />
                </div>
              </>
            )}

            {phoneDraft.provider === "pushover" && (
              <>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-pushover-token"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    App Token
                  </label>
                  <UiInput
                    id="phone-pushover-token"
                    type="password"
                    placeholder="a1b2c3d4..."
                    value={phoneDraft.pushover_app_token}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({ ...prev, pushover_app_token: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-pushover-user"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    User Key
                  </label>
                  <UiInput
                    id="phone-pushover-user"
                    type="password"
                    placeholder="uQiRzpo4DXghDmr9QzzfQu27cmVRsG"
                    value={phoneDraft.pushover_user_key}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({ ...prev, pushover_user_key: e.target.value }))
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label
                      htmlFor="phone-pushover-priority"
                      className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                    >
                      Priority
                    </label>
                    <UiSelect
                      id="phone-pushover-priority"
                      value={String(phoneDraft.pushover_priority)}
                      onChange={(e) =>
                        setPhoneDraft((prev) => ({
                          ...prev,
                          pushover_priority: Number.parseInt(e.target.value, 10) || 0,
                        }))
                      }
                      className="w-full"
                    >
                      <option value="-2">Lowest (-2)</option>
                      <option value="-1">Low (-1)</option>
                      <option value="0">Normal (0)</option>
                      <option value="1">High (1)</option>
                    </UiSelect>
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="phone-pushover-sound"
                      className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                    >
                      Sound (optional)
                    </label>
                    <UiInput
                      id="phone-pushover-sound"
                      placeholder="pushover"
                      value={phoneDraft.pushover_sound}
                      onChange={(e) =>
                        setPhoneDraft((prev) => ({ ...prev, pushover_sound: e.target.value }))
                      }
                    />
                  </div>
                </div>
              </>
            )}

            {phoneDraft.provider === "telegram" && (
              <>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-telegram-token"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    Bot Token
                  </label>
                  <UiInput
                    id="phone-telegram-token"
                    type="password"
                    placeholder="123456789:AAH..."
                    value={phoneDraft.telegram_bot_token}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({ ...prev, telegram_bot_token: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-telegram-chat"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    Chat ID
                  </label>
                  <UiInput
                    id="phone-telegram-chat"
                    placeholder="987654321"
                    value={phoneDraft.telegram_chat_id}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({ ...prev, telegram_chat_id: e.target.value }))
                    }
                  />
                </div>
              </>
            )}

            {phoneDraft.provider === "webhook" && (
              <>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-webhook-url"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    Webhook URL
                  </label>
                  <UiInput
                    id="phone-webhook-url"
                    type="url"
                    placeholder="https://discord.com/api/webhooks/..."
                    value={phoneDraft.webhook_url}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({ ...prev, webhook_url: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-webhook-header-name"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    Header Name (optional)
                  </label>
                  <UiInput
                    id="phone-webhook-header-name"
                    placeholder="Authorization"
                    value={phoneDraft.webhook_header_name}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({
                        ...prev,
                        webhook_header_name: e.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="phone-webhook-header-value"
                    className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]"
                  >
                    Header Value (optional)
                  </label>
                  <UiInput
                    id="phone-webhook-header-value"
                    type="password"
                    placeholder="Bearer ..."
                    value={phoneDraft.webhook_header_value}
                    onChange={(e) =>
                      setPhoneDraft((prev) => ({
                        ...prev,
                        webhook_header_value: e.target.value,
                      }))
                    }
                  />
                </div>
              </>
            )}

            <div className="flex items-center gap-2 pt-1">
              <UiButton
                type="button"
                variant="default"
                size="sm"
                disabled={savingPhone}
                onClick={() => void handleSavePhone()}
                className="flex-1"
              >
                {savingPhone ? "Saving..." : "Save Config"}
              </UiButton>
              <UiButton
                type="button"
                variant="outline"
                size="sm"
                disabled={testingPhone}
                onClick={() => void handleSendTestPhone()}
                className="flex-1"
              >
                {testingPhone ? "Sending..." : "Send Test Phone Alert"}
              </UiButton>
            </div>

            {phoneFeedback && (
              <div
                role="status"
                className={`rounded-md border px-2.5 py-2 text-[11px] ${
                  phoneFeedback.kind === "success"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-500"
                }`}
              >
                {phoneFeedback.text}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Email-on-Alert-Cross Settings */
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 text-[12px]">
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#181c27)] px-3 py-2.5">
              <div>
                <div className="text-[12px] font-medium text-[var(--app-text-strong,#f0f3fa)]">
                  Email on alert cross
                </div>
                <div className="text-[10px] text-[var(--app-muted,#868c9b)]">
                  Stored locally on your machine — never committed.
                </div>
              </div>
              <UiSwitch
                size="sm"
                aria-label="Enable email notifications on alert cross"
                checked={emailDraft.enabled}
                onCheckedChange={(checked) =>
                  setEmailDraft((prev) => ({ ...prev, enabled: checked }))
                }
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="email-provider-select" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                Delivery provider
              </label>
              <UiSelect
                id="email-provider-select"
                aria-label="Email delivery provider"
                value={emailDraft.provider}
                onChange={(e) =>
                  setEmailDraft((prev) => ({
                    ...prev,
                    provider: e.target.value as EmailProviderKind,
                  }))
                }
                className="w-full"
              >
                <option value="resend">Resend API</option>
                <option value="smtp">SMTP Server</option>
                <option value="webhook">Custom Webhook</option>
              </UiSelect>
            </div>

            <div className="space-y-1">
              <label htmlFor="email-to-input" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                Destination email (To)
              </label>
              <UiInput
                id="email-to-input"
                type="email"
                placeholder="you@example.com"
                value={emailDraft.to_email}
                onChange={(e) => setEmailDraft((prev) => ({ ...prev, to_email: e.target.value }))}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="email-from-input" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                Sender email (From)
              </label>
              <UiInput
                id="email-from-input"
                type="text"
                placeholder="Allegedly Alerts <onboarding@resend.dev>"
                value={emailDraft.from_email}
                onChange={(e) => setEmailDraft((prev) => ({ ...prev, from_email: e.target.value }))}
              />
            </div>

            {emailDraft.provider === "resend" && (
              <div className="space-y-1">
                <label htmlFor="email-resend-key" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                  Resend API Key
                </label>
                <UiInput
                  id="email-resend-key"
                  type="password"
                  placeholder="re_xxxxxxxxxxxxxxxx"
                  value={emailDraft.api_key}
                  onChange={(e) => setEmailDraft((prev) => ({ ...prev, api_key: e.target.value }))}
                />
              </div>
            )}

            {emailDraft.provider === "webhook" && (
              <>
                <div className="space-y-1">
                  <label htmlFor="email-webhook-url" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                    Webhook URL
                  </label>
                  <UiInput
                    id="email-webhook-url"
                    type="url"
                    placeholder="https://hooks.example.com/alert-email"
                    value={emailDraft.webhook_url}
                    onChange={(e) =>
                      setEmailDraft((prev) => ({ ...prev, webhook_url: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="email-webhook-token" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                    Bearer Token (optional)
                  </label>
                  <UiInput
                    id="email-webhook-token"
                    type="password"
                    placeholder="Optional Authorization token"
                    value={emailDraft.api_key}
                    onChange={(e) => setEmailDraft((prev) => ({ ...prev, api_key: e.target.value }))}
                  />
                </div>
              </>
            )}

            {emailDraft.provider === "smtp" && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-[1fr_76px] gap-2">
                  <div className="space-y-1">
                    <label htmlFor="email-smtp-host" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                      SMTP Host
                    </label>
                    <UiInput
                      id="email-smtp-host"
                      placeholder="smtp.gmail.com"
                      value={emailDraft.smtp_host}
                      onChange={(e) =>
                        setEmailDraft((prev) => ({ ...prev, smtp_host: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="email-smtp-port" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                      Port
                    </label>
                    <UiInput
                      id="email-smtp-port"
                      type="number"
                      value={emailDraft.smtp_port}
                      onChange={(e) =>
                        setEmailDraft((prev) => ({
                          ...prev,
                          smtp_port: Number.parseInt(e.target.value, 10) || 587,
                        }))
                      }
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label htmlFor="email-smtp-user" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                    SMTP Username
                  </label>
                  <UiInput
                    id="email-smtp-user"
                    placeholder="user@gmail.com"
                    value={emailDraft.smtp_username}
                    onChange={(e) =>
                      setEmailDraft((prev) => ({ ...prev, smtp_username: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="email-smtp-pass" className="block text-[11px] font-medium text-[var(--app-muted,#868c9b)]">
                    SMTP Password / App Password
                  </label>
                  <UiInput
                    id="email-smtp-pass"
                    type="password"
                    placeholder="••••••••••••"
                    value={emailDraft.smtp_password}
                    onChange={(e) =>
                      setEmailDraft((prev) => ({ ...prev, smtp_password: e.target.value }))
                    }
                  />
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11px] text-[var(--app-text,#d1d4dc)]">Use TLS / STARTTLS</span>
                  <UiSwitch
                    size="sm"
                    aria-label="Use TLS for SMTP"
                    checked={emailDraft.smtp_use_tls}
                    onCheckedChange={(checked) =>
                      setEmailDraft((prev) => ({ ...prev, smtp_use_tls: checked }))
                    }
                  />
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <UiButton
                type="button"
                variant="default"
                size="sm"
                disabled={savingEmail}
                onClick={() => void handleSaveEmail()}
                className="flex-1"
              >
                {savingEmail ? "Saving..." : "Save Config"}
              </UiButton>
              <UiButton
                type="button"
                variant="outline"
                size="sm"
                disabled={testingEmail}
                onClick={() => void handleSendTest()}
                className="flex-1"
              >
                {testingEmail ? "Sending..." : "Send Test Email"}
              </UiButton>
            </div>

            {emailFeedback && (
              <div
                role="status"
                className={`rounded-md border px-2.5 py-2 text-[11px] ${
                  emailFeedback.kind === "success"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-500"
                }`}
              >
                {emailFeedback.text}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
