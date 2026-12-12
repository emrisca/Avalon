import { useEffect, useRef, useState } from "react";
import type { BootConfig } from "@avalon/ipc-client";
import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { SettingsCogIcon, UiButton, UiInput, UiSettingRow, UiSwitch, UiSelect } from "./primitives";
import { ColorPickerButton, type PickerLineStyle } from "./color-picker";
import { useDraggableDialog } from "./draggable-dialog";
import {
  APP_THEME_PRESETS,
  cloneAppAppearance,
  DEFAULT_APP_APPEARANCE,
  getAppAppearanceForMode,
  type AppAppearanceSettings,
} from "./app-appearance";
import {
  AVALON_RELEASES_URL,
  formatLastChecked,
  formatReleaseDate,
  formatUpdateBytes,
  isUpdateBusy,
  type AppUpdateController,
} from "./app-updates";
import {
  isProviderConfigured,
  MARKET_DATA_PROVIDERS,
  type MarketProviderConfigMap,
  type MarketProviderId,
  type StoredProviderConfig,
} from "./market-providers";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { encodeQrMatrix, qrMatrixToSvgPath } from "./qr-code";

export interface MobileServerStatus {
  running: boolean;
  port: number;
  lan_ip: string;
  url: string;
  token: string;
}
import {
  cloneChartSettings,
  DEFAULT_CHART_SETTINGS,
  DEFAULT_CHART_TEMPLATES,
  TIMEZONE_OPTIONS,
  type BidAskMode,
  type ChartSettings,
  type ChartSettingsTemplate,
  type DateFormatMode,
  type PnlDisplayMode,
  type PrecisionMode,
  type PriceLabelMode,
  type ScalesPlacementMode,
  type SymbolPriceScaleMode,
  type TitleDisplayMode,
  type VisibilityMode,
  type WatermarkMode,
} from "./chart-settings";

export interface ChartSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: ChartSettings;
  onSettingsChange: (next: ChartSettings) => void;
  templates?: readonly ChartSettingsTemplate[];
  onApplyTemplate?: (template: ChartSettingsTemplate) => void;
  onSaveTemplate?: (name: string, settings: ChartSettings) => void;
  onDeleteTemplate?: (templateId: string) => void;
  onApplyDefaults?: () => void;
  bootConfig: BootConfig;
  compactDensity: boolean;
  onCompactDensityChange: (next: boolean) => void;
  showProvenanceOverlay: boolean;
  onShowProvenanceOverlayChange: (next: boolean) => void;
  /** App-wide appearance (shell/chrome outside the chart canvas) */
  appAppearance?: AppAppearanceSettings;
  onAppAppearanceChange?: (next: AppAppearanceSettings) => void;
  /** Market data provider credentials / subscriptions */
  providerConfigs?: MarketProviderConfigMap;
  onProviderConfigsChange?: (next: MarketProviderConfigMap) => void;
  /** Optional tab to focus when opening (e.g. "appearance" or "providers") */
  initialTab?: string;
  /** Optional provider ID to auto-expand on the Data Providers tab */
  highlightProviderId?: MarketProviderId | null;
  /** In-app updater state and actions */
  appUpdates?: AppUpdateController;
  /** Local LAN Mobile Companion server state and controls */
  mobileServerStatus?: MobileServerStatus | null;
  mobileServerBusy?: boolean;
  mobileServerError?: string | null;
  onStartMobileServer?: (port?: number) => void;
  onStopMobileServer?: () => void;
  /** Remote 24/7 Avalon Node (Heatmap Collector + Discord Alerts over LAN/Tailscale) */
  remoteNodeUrl?: string;
  remoteNodeStatus?: {
    connected: boolean;
    hostname?: string;
    heatmapRows?: number;
    tradeRows?: number;
    gexRows?: number;
    candleRows?: number;
    activeAlerts?: number;
    discordConfigured?: boolean;
    error?: string | null;
  } | null;
  onSaveRemoteNodeUrl?: (url: string) => void;
  onSaveRemoteDiscordWebhook?: (webhookUrl: string) => Promise<void> | void;
  onTestRemoteDiscord?: (webhookUrl?: string) => Promise<void> | void;
}

const SELECT_CLS =
  "h-[30px] rounded-[6px] border border-[var(--app-border,#252830)] bg-[var(--app-input-bg,#0d0f14)] px-2.5 text-xs text-[var(--app-text-strong,#f4f4f5)] outline-none focus:border-[var(--app-accent,#ededed)]";
const INPUT_NUM_CLS =
  "h-[30px] w-24 rounded-[6px] border border-[var(--app-border,#252830)] bg-[var(--app-input-bg,#0d0f14)] px-2.5 font-mono text-xs tabular-nums text-[var(--app-text-strong,#f4f4f5)] outline-none focus:border-[var(--app-accent,#ededed)]";
const CHECKBOX_CLS =
  "h-4 w-4 cursor-pointer rounded border border-[var(--app-border,#3c414f)] bg-[var(--app-input-bg,#181a20)] accent-[var(--app-accent,#f1f3f8)]";
const SECTION_HDR_CLS =
  "pt-3 first:pt-0 text-[12px] font-medium text-[var(--app-muted,#9ca3af)]";

function ColorSwatch({
  value,
  onChange,
  label,
  opacity,
  onOpacityChange,
  lineStyle,
  onLineStyleChange,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
  opacity?: number;
  onOpacityChange?: (next: number) => void;
  lineStyle?: PickerLineStyle;
  onLineStyleChange?: (next: PickerLineStyle) => void;
}) {
  return (
    <ColorPickerButton
      value={value}
      onChange={onChange}
      ariaLabel={label}
      opacity={opacity}
      onOpacityChange={onOpacityChange}
      lineStyle={lineStyle}
      onLineStyleChange={onLineStyleChange}
    />
  );
}

function VisibilitySelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: VisibilityMode;
  onChange: (next: VisibilityMode) => void;
}) {
  return (
    <UiSelect
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as VisibilityMode)}
      className={`${SELECT_CLS} w-48`}
    >
      <option value="hover">Visible on mouse over</option>
      <option value="always">Always visible</option>
      <option value="never">Always invisible</option>
    </UiSelect>
  );
}

export function ChartSettingsDialog({
  open,
  onOpenChange,
  settings,
  onSettingsChange,
  templates = DEFAULT_CHART_TEMPLATES,
  onApplyTemplate,
  onSaveTemplate,
  onDeleteTemplate,
  onApplyDefaults,
  bootConfig,
  compactDensity,
  onCompactDensityChange,
  showProvenanceOverlay,
  onShowProvenanceOverlayChange,
  appAppearance = DEFAULT_APP_APPEARANCE,
  onAppAppearanceChange,
  providerConfigs = {},
  onProviderConfigsChange,
  initialTab = "symbol",
  highlightProviderId = null,
  appUpdates,
  mobileServerStatus = null,
  mobileServerBusy = false,
  mobileServerError = null,
  onStartMobileServer,
  onStopMobileServer,
  remoteNodeUrl = "",
  remoteNodeStatus = null,
  onSaveRemoteNodeUrl,
  onSaveRemoteDiscordWebhook,
  onTestRemoteDiscord,
}: ChartSettingsDialogProps) {
  const [copiedMobileUrl, setCopiedMobileUrl] = useState(false);
  const [draftNodeUrl, setDraftNodeUrl] = useState(remoteNodeUrl);
  const [draftDiscordWebhook, setDraftDiscordWebhook] = useState("");
  const [discordNotice, setDiscordNotice] = useState<string | null>(null);
  const [discordBusy, setDiscordBusy] = useState(false);
  const snapshotRef = useRef<ChartSettings>(cloneChartSettings(settings));
  const appearanceSnapshotRef = useRef<AppAppearanceSettings>(cloneAppAppearance(appAppearance));
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [expandedProvider, setExpandedProvider] = useState<MarketProviderId | null>(
    highlightProviderId,
  );
  const [draftProviderFields, setDraftProviderFields] = useState<
    Partial<Record<MarketProviderId, StoredProviderConfig>>
  >({});
  const [savedNoticeId, setSavedNoticeId] = useState<MarketProviderId | null>(null);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveTemplateName, setSaveTemplateName] = useState("");
  const [overwriteTarget, setOverwriteTarget] = useState<ChartSettingsTemplate | null>(null);
  const desktop = typeof window === "undefined" ? undefined : window.__TAURI_INTERNALS__;
  const [mcpSettings, setMcpSettings] = useState<{ enabled: boolean; dataDir: string } | null>(null);
  const [mcpPending, setMcpPending] = useState(false);
  const [mcpNotice, setMcpNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open || activeTab !== "mcp" || !desktop) return;
    let current = true;
    setMcpPending(true);
    setMcpNotice(null);
    void desktop.invoke<{ enabled: boolean; dataDir: string }>("local_mcp_settings")
      .then((value) => { if (current) setMcpSettings(value); })
      .catch(() => {
        if (current) {
          setMcpSettings(null);
          setMcpNotice("Could not load local MCP settings.");
        }
      })
      .finally(() => { if (current) setMcpPending(false); });
    return () => { current = false; };
  }, [activeTab, desktop, open]);

  async function setLocalMcpEnabled(enabled: boolean) {
    if (!desktop || mcpPending) return;
    setMcpPending(true);
    setMcpNotice(null);
    try {
      setMcpSettings(await desktop.invoke<{ enabled: boolean; dataDir: string }>(
        "local_mcp_settings", { enabled },
      ));
    } catch {
      setMcpNotice("Could not change local MCP access.");
    } finally {
      setMcpPending(false);
    }
  }

  const mcpSnippet = mcpSettings && JSON.stringify({
    mcpServers: {
      avalon: { command: "avalon-mcp", args: ["--data-dir", mcpSettings.dataDir] },
    },
  }, null, 2);

  useEffect(() => {
    if (open) {
      snapshotRef.current = cloneChartSettings(settings);
      appearanceSnapshotRef.current = cloneAppAppearance(appAppearance);
      setActiveTab(initialTab || "symbol");
      if (highlightProviderId) {
        setExpandedProvider(highlightProviderId);
      }
      setTemplateMenuOpen(false);
      setSaveModalOpen(false);
      setSaveTemplateName("");
      setOverwriteTarget(null);
      setSavedNoticeId(null);
      setDraftNodeUrl(remoteNodeUrl);
      setDiscordNotice(null);
    }
  }, [open, initialTab, highlightProviderId, remoteNodeUrl]);

  const settingsDrag = useDraggableDialog(open);
  const saveModalDrag = useDraggableDialog(saveModalOpen);

  const update = <K extends keyof ChartSettings>(
    section: K,
    patch: Partial<ChartSettings[K]>,
  ) => {
    const next: ChartSettings = {
      ...settings,
      [section]: {
        ...settings[section],
        ...patch,
      },
    };
    // Keep Buy/sell buttons synchronized between Status line and Trading tabs
    if (section === "statusLine" && "buySellButtons" in patch) {
      next.trading = { ...next.trading, buySellButtons: Boolean(patch.buySellButtons) };
    }
    if (section === "trading" && "buySellButtons" in patch) {
      next.statusLine = { ...next.statusLine, buySellButtons: Boolean(patch.buySellButtons) };
    }
    onSettingsChange(next);
  };

  const handleCancel = () => {
    onSettingsChange(cloneChartSettings(snapshotRef.current));
    onAppAppearanceChange?.(cloneAppAppearance(appearanceSnapshotRef.current));
    onOpenChange(false);
  };



  const getDraftForProvider = (id: MarketProviderId): StoredProviderConfig => {
    return (
      draftProviderFields[id] ??
      providerConfigs[id] ?? {
        enabled: false,
      }
    );
  };

  const setDraftField = (
    id: MarketProviderId,
    field: keyof StoredProviderConfig,
    val: string,
  ) => {
    const cur = getDraftForProvider(id);
    setDraftProviderFields((prev) => ({
      ...prev,
      [id]: {
        ...cur,
        [field]: val,
      },
    }));
  };

  const handleSaveProvider = (id: MarketProviderId) => {
    if (!onProviderConfigsChange) return;
    const draft = getDraftForProvider(id);
    const next: MarketProviderConfigMap = {
      ...providerConfigs,
      [id]: {
        ...draft,
        enabled: true,
        savedAt: Date.now(),
      },
    };
    onProviderConfigsChange(next);
    setSavedNoticeId(id);
    window.setTimeout(() => {
      setSavedNoticeId((curr) => (curr === id ? null : curr));
    }, 2200);
  };

  const handleDisconnectProvider = (id: MarketProviderId) => {
    if (!onProviderConfigsChange) return;
    const next: MarketProviderConfigMap = { ...providerConfigs };
    delete next[id];
    onProviderConfigsChange(next);
    setDraftProviderFields((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handleSaveTemplateAttempt = () => {
    const trimmed = saveTemplateName.trim();
    if (!trimmed) return;
    const existing = templates.find(
      (t) => t.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) {
      setOverwriteTarget(existing);
      return;
    }
    onSaveTemplate?.(trimmed, cloneChartSettings(settings));
    setSaveModalOpen(false);
    setSaveTemplateName("");
    setOverwriteTarget(null);
  };

  const handleConfirmOverwriteTemplate = () => {
    const trimmed = saveTemplateName.trim();
    if (!trimmed) return;
    onSaveTemplate?.(trimmed, cloneChartSettings(settings));
    setSaveModalOpen(false);
    setSaveTemplateName("");
    setOverwriteTarget(null);
  };

  const tabCls =
    "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-[13px] text-[#9598a1] hover:bg-white/[0.06] hover:text-[#f0f3fa] data-selected:bg-white/[0.10] data-selected:font-medium data-selected:text-[#ffffff] focus-visible:outline-2 focus-visible:outline-white/50";

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        aria-label="Settings"
        title={
          appUpdates?.status === "available" && appUpdates.available
            ? `Chart & Terminal Settings (Update v${appUpdates.available.version} available)`
            : "Chart & Terminal Settings"
        }
        className="relative flex h-7 w-7 items-center justify-center rounded-md text-[#959baa] hover:bg-white/[0.06] hover:text-white focus-visible:outline-2 focus-visible:outline-white/50"
      >
        <SettingsCogIcon className="h-[17px] w-[17px]" />
        {appUpdates?.status === "available" && (
          <span
            data-testid="settings-update-dot"
            aria-hidden="true"
            className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-[var(--app-chrome-bg,#131722)]"
          />
        )}
      </DialogTrigger>

      <DialogBackdrop className="fixed inset-0 z-50 bg-transparent" />

      <DialogContent
        style={settingsDrag.dialogStyle}
        className="fixed left-1/2 top-1/2 z-50 flex h-[min(620px,86vh)] w-[min(720px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[10px] border border-white/[0.14] bg-[var(--app-surface-bg,#1e222d)] text-[#d1d4dc] shadow-[0_20px_56px_rgba(0,0,0,0.68)]"
      >
        {/* Header (drag handle) */}
        <div
          {...settingsDrag.dragHandleProps}
          className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.06] px-5"
        >
          <div>
            <DialogTitle className="text-[17px] font-semibold tracking-tight text-[#f1f3f8]">
              Settings
            </DialogTitle>
            <DialogDescription className="sr-only">
              Configure chart symbol, status line, scales and lines, canvas, trading, alerts, events, and offline safety settings.
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Done"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa1b2] hover:bg-white/[0.06] hover:text-white focus-visible:outline-2 focus-visible:outline-white/50"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5" strokeLinecap="round" />
            </svg>
          </DialogClose>
        </div>

        {/* Two-column body: vertical sidebar + scrollable form panel */}
        <Tabs orientation="vertical" value={activeTab} onValueChange={(v) => { if (v) setActiveTab(v); }} className="flex min-h-0 flex-1 flex-row">
          <TabsList
            aria-label="Chart settings categories"
            className="flex w-48 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#181c27)] p-2.5"
          >
            <TabsTab value="symbol" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M5.5 2.5v2.5M5.5 12v3.5M12.5 3.5v3M12.5 13v2.5" strokeLinecap="round" />
                <rect x="4" y="5" width="3" height="7" rx="0.6" />
                <rect x="11" y="6.5" width="3" height="6.5" rx="0.6" />
              </svg>
              <span>Symbol</span>
            </TabsTab>
            <TabsTab value="status" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M3 4.5h12M3 8h9M3 11.5h11M3 15h6" strokeLinecap="round" />
              </svg>
              <span>Status line</span>
            </TabsTab>
            <TabsTab value="scales" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M4.5 3v10.5H15M3 4.5 4.5 3 6 4.5M13.5 12 15 13.5 13.5 15" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Scales and lines</span>
            </TabsTab>
            <TabsTab value="canvas" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M12.2 3.3 14.7 5.8 6.8 13.7 3.5 14.5 4.3 11.2 12.2 3.3Z" strokeLinejoin="round" />
              </svg>
              <span>Canvas</span>
            </TabsTab>
            <TabsTab value="trading" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M2.5 12.5 6.5 8.5 9.5 11.5 15.5 5.5M12 5.5h3.5V9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>Trading</span>
            </TabsTab>
            <TabsTab value="alerts" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <circle cx="9" cy="10" r="5" />
                <path d="M9 7.5V10l1.8 1.2M4.5 3.8 2.8 5.4M13.5 3.8l1.7 1.6" strokeLinecap="round" />
              </svg>
              <span>Alerts</span>
            </TabsTab>
            <TabsTab value="events" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <rect x="3" y="4" width="12" height="11" rx="1.5" />
                <path d="M3 7.5h12M6.2 2.5v2.5M11.8 2.5v2.5" strokeLinecap="round" />
              </svg>
              <span>Events</span>
            </TabsTab>

            <div className="my-1.5 h-px bg-[var(--app-border,#23262f)]" aria-hidden="true" />

            <TabsTab value="appearance" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <circle cx="9" cy="9" r="6" />
                <circle cx="6.8" cy="7.5" r="1" fill="currentColor" stroke="none" />
                <circle cx="10.2" cy="6.4" r="1" fill="currentColor" stroke="none" />
                <circle cx="12" cy="9.2" r="1" fill="currentColor" stroke="none" />
                <path d="M9 15a2.5 2.5 0 0 0 2.5-2.5c0-.8-.5-1.3-.5-1.9 0-.5.4-.8 1-.8h1.5" strokeLinecap="round" />
              </svg>
              <span>Appearance</span>
            </TabsTab>
            <TabsTab value="providers" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <ellipse cx="9" cy="4.8" rx="5.5" ry="2.2" />
                <path d="M3.5 4.8v4.2c0 1.2 2.5 2.2 5.5 2.2s5.5-1 5.5-2.2V4.8" />
                <path d="M3.5 9v4.2c0 1.2 2.5 2.2 5.5 2.2s5.5-1 5.5-2.2V9" />
              </svg>
              <span>Data Providers</span>
            </TabsTab>
            <TabsTab value="display" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <rect x="2.5" y="3.5" width="13" height="11" rx="1.5" />
                <path d="M8 3.5v11" />
              </svg>
              <span>Workspace Display</span>
            </TabsTab>
            <TabsTab value="updates" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M9 3.25v7.5m0 0-2.75-2.75M9 10.75l2.75-2.75" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M3.75 12.25v1.5a1 1 0 0 0 1 1h8.5a1 1 0 0 0 1-1v-1.5" strokeLinecap="round" />
              </svg>
              <span className="flex flex-1 items-center justify-between gap-2">
                <span>Updates</span>
                {appUpdates?.status === "available" && (
                  <span
                    aria-label="Update available"
                    className="h-2 w-2 rounded-full bg-emerald-400"
                  />
                )}
              </span>
            </TabsTab>
            <TabsTab value="safety" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M9 2.5 14.5 4.8v4c0 3.3-2.3 5.7-5.5 6.8-3.2-1.1-5.5-3.5-5.5-6.8v-4L9 2.5Z" strokeLinejoin="round" />
              </svg>
              <span>Safety &amp; Offline Boot</span>
            </TabsTab>
            <TabsTab value="mcp" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <rect x="3" y="4" width="12" height="10" rx="2" />
                <path d="M6.5 8.5 8 10l-1.5 1.5M9.8 11.5h2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>AI / Local MCP</span>
            </TabsTab>
            <TabsTab value="beta" className={tabCls}>
              <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M7 2.75h4M7.75 2.75v4.1L4.2 13.2a1.4 1.4 0 0 0 1.22 2.05h7.16a1.4 1.4 0 0 0 1.22-2.05l-3.55-6.35v-4.1" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M5.7 11.25h6.6" strokeLinecap="round" />
              </svg>
              <span className="flex flex-1 items-center justify-between gap-2">
                <span>Beta Features</span>
                {mobileServerStatus?.running && (
                  <span
                    aria-label="Mobile server running"
                    className="h-2 w-2 rounded-full bg-emerald-400"
                  />
                )}
              </span>
            </TabsTab>
          </TabsList>

          {/* Right Form Container */}
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 text-[13px]">
            {/* 1. SYMBOL */}
            <TabsPanel value="symbol" className="space-y-3">
              <div className={SECTION_HDR_CLS}>Candles</div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.symbol.colorBarsOnPrevClose}
                  onChange={(e) => update("symbol", { colorBarsOnPrevClose: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Color bars based on previous close</span>
              </label>

              <div className="grid grid-cols-[160px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.symbol.bodyEnabled}
                    onChange={(e) => update("symbol", { bodyEnabled: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Body</span>
                </label>
                <div className="flex items-center gap-2">
                  <ColorSwatch
                    label="Up candle body color"
                    value={settings.symbol.bodyUpColor}
                    onChange={(bodyUpColor) => update("symbol", { bodyUpColor })}
                  />
                  <ColorSwatch
                    label="Down candle body color"
                    value={settings.symbol.bodyDownColor}
                    onChange={(bodyDownColor) => update("symbol", { bodyDownColor })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-[160px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.symbol.borderEnabled}
                    onChange={(e) => update("symbol", { borderEnabled: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Borders</span>
                </label>
                <div className="flex items-center gap-2">
                  <ColorSwatch
                    label="Up candle border color"
                    value={settings.symbol.borderUpColor}
                    onChange={(borderUpColor) => update("symbol", { borderUpColor })}
                  />
                  <ColorSwatch
                    label="Down candle border color"
                    value={settings.symbol.borderDownColor}
                    onChange={(borderDownColor) => update("symbol", { borderDownColor })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-[160px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.symbol.wickEnabled}
                    onChange={(e) => update("symbol", { wickEnabled: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Wick</span>
                </label>
                <div className="flex items-center gap-2">
                  <ColorSwatch
                    label="Up candle wick color"
                    value={settings.symbol.wickUpColor}
                    onChange={(wickUpColor) => update("symbol", { wickUpColor })}
                  />
                  <ColorSwatch
                    label="Down candle wick color"
                    value={settings.symbol.wickDownColor}
                    onChange={(wickDownColor) => update("symbol", { wickDownColor })}
                  />
                </div>
              </div>

              <div className={SECTION_HDR_CLS}>Data Modification</div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.symbol.useSettlementAsCloseOnDaily}
                  onChange={(e) =>
                    update("symbol", { useSettlementAsCloseOnDaily: e.target.checked })
                  }
                  className={CHECKBOX_CLS}
                />
                <span>Use settlement as close on daily interval</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.symbol.adjustForContractChanges}
                  onChange={(e) =>
                    update("symbol", { adjustForContractChanges: e.target.checked })
                  }
                  className={CHECKBOX_CLS}
                />
                <span>Adjust for contract changes</span>
              </label>

              <div className="grid grid-cols-[160px_1fr] items-center gap-2 pt-1">
                <label htmlFor="cfg-precision" className="text-[#c8cdd9]">
                  Precision
                </label>
                <UiSelect
                  id="cfg-precision"
                  value={settings.symbol.precision}
                  onChange={(e) =>
                    update("symbol", { precision: e.target.value as PrecisionMode })
                  }
                  className={`${SELECT_CLS} w-44`}
                >
                  <option value="Default">Default</option>
                  <option value="1/100">1/100</option>
                  <option value="1/1000">1/1000</option>
                  <option value="1/10000">1/10000</option>
                </UiSelect>
              </div>

              <div className="grid grid-cols-[160px_1fr] items-center gap-2">
                <label htmlFor="cfg-timezone" className="text-[#c8cdd9]">
                  Timezone
                </label>
                <UiSelect
                  id="cfg-timezone"
                  value={settings.symbol.timezone}
                  onChange={(e) => update("symbol", { timezone: e.target.value })}
                  className={`${SELECT_CLS} w-44`}
                >
                  {TIMEZONE_OPTIONS.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.label}
                    </option>
                  ))}
                </UiSelect>
              </div>
            </TabsPanel>

            {/* 2. STATUS LINE */}
            <TabsPanel value="status" className="space-y-3">
              <div className={SECTION_HDR_CLS}>Instrument</div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.logo}
                  onChange={(e) => update("statusLine", { logo: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Logo</span>
              </label>

              <div className="grid grid-cols-[160px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.statusLine.title}
                    onChange={(e) => update("statusLine", { title: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Title</span>
                </label>
                <UiSelect
                  aria-label="Status line title format"
                  value={settings.statusLine.titleMode}
                  onChange={(e) =>
                    update("statusLine", { titleMode: e.target.value as TitleDisplayMode })
                  }
                  className={`${SELECT_CLS} w-44`}
                >
                  <option value="symbol_and_name">Symbol and name</option>
                  <option value="symbol">Ticker only</option>
                  <option value="description">Description only</option>
                </UiSelect>
              </div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.openMarketStatus}
                  onChange={(e) => update("statusLine", { openMarketStatus: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Open market status</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.chartValues}
                  onChange={(e) => update("statusLine", { chartValues: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Chart values</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.barChangeValues}
                  onChange={(e) => update("statusLine", { barChangeValues: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Bar change values</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.volume}
                  onChange={(e) => update("statusLine", { volume: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Volume</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.lastDayChangeValues}
                  onChange={(e) =>
                    update("statusLine", { lastDayChangeValues: e.target.checked })
                  }
                  className={CHECKBOX_CLS}
                />
                <span>Last day change values</span>
              </label>

              <div>
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.statusLine.buySellButtons}
                    onChange={(e) => update("statusLine", { buySellButtons: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Buy/sell buttons</span>
                </label>
                <p className="mt-0.5 pl-6 text-[11px] text-[#787e8d]">
                  Displays buy and sell buttons directly on the chart
                </p>
              </div>

              <div className={SECTION_HDR_CLS}>Indicators</div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.indicatorTitles}
                  onChange={(e) => update("statusLine", { indicatorTitles: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Titles</span>
              </label>

              <label className="flex items-center gap-2.5 pl-6 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.indicatorInputs}
                  onChange={(e) => update("statusLine", { indicatorInputs: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Inputs</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.statusLine.indicatorValues}
                  onChange={(e) => update("statusLine", { indicatorValues: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Values</span>
              </label>

              <div className="grid grid-cols-[160px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.statusLine.background}
                    onChange={(e) => update("statusLine", { background: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Background</span>
                </label>
                <input
                  type="range"
                  aria-label="Status line background opacity"
                  min={0}
                  max={100}
                  value={settings.statusLine.backgroundOpacity}
                  onChange={(e) =>
                    update("statusLine", {
                      backgroundOpacity: Number.parseInt(e.target.value, 10) || 0,
                    })
                  }
                  className="h-1.5 w-44 cursor-pointer accent-[#e4e4e7]"
                />
              </div>
            </TabsPanel>

            {/* 3. SCALES AND LINES */}
            <TabsPanel value="scales" className="space-y-3">
              <div className="grid grid-cols-[190px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Currency and Unit</span>
                <VisibilitySelect
                  label="Currency and Unit visibility"
                  value={settings.scales.currencyAndUnit}
                  onChange={(currencyAndUnit) => update("scales", { currencyAndUnit })}
                />
              </div>

              <div className="grid grid-cols-[190px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Scale modes (A and L)</span>
                <VisibilitySelect
                  label="Scale modes A and L visibility"
                  value={settings.scales.scaleModesButtons}
                  onChange={(scaleModesButtons) => update("scales", { scaleModesButtons })}
                />
              </div>

              <div className="grid grid-cols-[190px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.scales.lockPriceToBarRatio}
                    onChange={(e) =>
                      update("scales", { lockPriceToBarRatio: e.target.checked })
                    }
                    className={CHECKBOX_CLS}
                  />
                  <span>Lock price to bar ratio</span>
                </label>
                <input
                  type="number"
                  aria-label="Price to bar ratio value"
                  step="0.1"
                  value={settings.scales.priceToBarRatio}
                  disabled={!settings.scales.lockPriceToBarRatio}
                  onChange={(e) =>
                    update("scales", {
                      priceToBarRatio: Number.parseFloat(e.target.value) || 63.3106585,
                    })
                  }
                  className={`${INPUT_NUM_CLS} w-48 disabled:opacity-45`}
                />
              </div>

              <div className="grid grid-cols-[190px_1fr] items-center gap-2">
                <label htmlFor="cfg-scales-placement" className="text-[#c8cdd9]">
                  Scales placement
                </label>
                <UiSelect
                  id="cfg-scales-placement"
                  value={settings.scales.scalesPlacement}
                  onChange={(e) =>
                    update("scales", {
                      scalesPlacement: e.target.value as ScalesPlacementMode,
                    })
                  }
                  className={`${SELECT_CLS} w-48`}
                >
                  <option value="auto">Auto</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                </UiSelect>
              </div>

              <div className={SECTION_HDR_CLS}>Price Labels &amp; Lines</div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.scales.noOverlappingLabels}
                  onChange={(e) => update("scales", { noOverlappingLabels: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>No overlapping labels</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.scales.plusButton}
                  onChange={(e) => update("scales", { plusButton: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Plus button</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.scales.countdownToBarClose}
                  onChange={(e) => update("scales", { countdownToBarClose: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Countdown to bar close</span>
              </label>

              <div className="grid grid-cols-[190px_1fr] items-start gap-2">
                <span className="pt-1.5 text-[#c8cdd9]">Symbol</span>
                <div className="space-y-1.5">
                  <UiSelect
                    aria-label="Symbol price label mode"
                    value={settings.scales.symbolPriceLabel}
                    onChange={(e) =>
                      update("scales", {
                        symbolPriceLabel: e.target.value as PriceLabelMode,
                      })
                    }
                    className={`${SELECT_CLS} w-48`}
                  >
                    <option value="value_line">Value, line</option>
                    <option value="value">Value</option>
                    <option value="hidden">Hidden</option>
                  </UiSelect>
                  <UiSelect
                    aria-label="Symbol price value mode"
                    value={settings.scales.symbolPriceMode}
                    onChange={(e) =>
                      update("scales", {
                        symbolPriceMode: e.target.value as SymbolPriceScaleMode,
                      })
                    }
                    className={`${SELECT_CLS} block w-48`}
                  >
                    <option value="according_to_scale">Value according to scale</option>
                    <option value="last_value">Last value</option>
                  </UiSelect>
                </div>
              </div>

              <div className="grid grid-cols-[190px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Indicators and financials</span>
                <UiSelect
                  aria-label="Indicators and financials price label"
                  value={settings.scales.indicatorsLabel}
                  onChange={(e) =>
                    update("scales", {
                      indicatorsLabel: e.target.value as "value" | "hidden",
                    })
                  }
                  className={`${SELECT_CLS} w-48`}
                >
                  <option value="value">Value</option>
                  <option value="hidden">Hidden</option>
                </UiSelect>
              </div>

              <div className="grid grid-cols-[190px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">High and low</span>
                <UiSelect
                  aria-label="High and low price labels"
                  value={settings.scales.highAndLow}
                  onChange={(e) =>
                    update("scales", { highAndLow: e.target.value as PriceLabelMode })
                  }
                  className={`${SELECT_CLS} w-48`}
                >
                  <option value="hidden">Hidden</option>
                  <option value="value_line">Value, line</option>
                  <option value="value">Value</option>
                </UiSelect>
              </div>

              <div className="grid grid-cols-[190px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Bid and ask</span>
                <div className="flex items-center gap-2">
                  <UiSelect
                    aria-label="Bid and ask lines"
                    value={settings.scales.bidAndAsk}
                    onChange={(e) =>
                      update("scales", { bidAndAsk: e.target.value as BidAskMode })
                    }
                    className={`${SELECT_CLS} w-36`}
                  >
                    <option value="hidden">Hidden</option>
                    <option value="lines_and_labels">Lines &amp; labels</option>
                  </UiSelect>
                  <ColorSwatch
                    label="Bid line color"
                    value={settings.scales.bidColor}
                    onChange={(bidColor) => update("scales", { bidColor })}
                  />
                  <ColorSwatch
                    label="Ask line color"
                    value={settings.scales.askColor}
                    onChange={(askColor) => update("scales", { askColor })}
                  />
                </div>
              </div>

              <div className={SECTION_HDR_CLS}>Time Scale</div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.scales.dayOfWeekOnLabels}
                  onChange={(e) => update("scales", { dayOfWeekOnLabels: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Day of week on labels</span>
              </label>

              <div className="grid grid-cols-[190px_1fr] items-center gap-2">
                <label htmlFor="cfg-date-format" className="text-[#c8cdd9]">
                  Date format
                </label>
                <UiSelect
                  id="cfg-date-format"
                  value={settings.scales.dateFormat}
                  onChange={(e) =>
                    update("scales", { dateFormat: e.target.value as DateFormatMode })
                  }
                  className={`${SELECT_CLS} w-48`}
                >
                  <option value="ddd dd MMM 'yy">Mon 29 Sep '97</option>
                  <option value="yyyy-MM-dd">1997-09-29</option>
                  <option value="MM/dd/yyyy">09/29/1997</option>
                  <option value="dd MMM 'yy">29 Sep '97</option>
                </UiSelect>
              </div>
            </TabsPanel>

            {/* 4. CANVAS */}
            <TabsPanel value="canvas" className="space-y-3">
              <div className={SECTION_HDR_CLS}>Chart Basic Styles</div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Background</span>
                <div className="flex items-center gap-2">
                  <UiSelect
                    aria-label="Canvas background type"
                    value={settings.canvas.backgroundType}
                    onChange={(e) =>
                      update("canvas", {
                        backgroundType: e.target.value as "solid" | "gradient",
                      })
                    }
                    className={`${SELECT_CLS} w-36`}
                  >
                    <option value="solid">Solid</option>
                    <option value="gradient">Gradient</option>
                  </UiSelect>
                  <ColorSwatch
                    label="Canvas background color"
                    value={settings.canvas.backgroundColor}
                    opacity={settings.canvas.backgroundOpacity ?? 1}
                    onOpacityChange={(backgroundOpacity) => update("canvas", { backgroundOpacity })}
                    onChange={(backgroundColor) => update("canvas", { backgroundColor })}
                  />
                  {settings.canvas.backgroundType === "gradient" && (
                    <ColorSwatch
                      label="Canvas bottom gradient color"
                      value={settings.canvas.backgroundColorBottom}
                      opacity={settings.canvas.backgroundOpacityBottom ?? 1}
                      onOpacityChange={(backgroundOpacityBottom) => update("canvas", { backgroundOpacityBottom })}
                      onChange={(backgroundColorBottom) =>
                        update("canvas", { backgroundColorBottom })
                      }
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label className="flex items-center gap-2 text-[#d4d8e2]">
                  <UiSwitch
                    aria-label="Vertical grid lines"
                    checked={settings.canvas.vertGridLines}
                    onCheckedChange={(vertGridLines) => update("canvas", { vertGridLines })}
                  />
                  <span>Vertical grid lines</span>
                </label>
                <ColorSwatch
                  label="Vertical grid lines color"
                  value={settings.canvas.vertGridColor}
                  opacity={settings.canvas.vertGridOpacity ?? 1}
                  onOpacityChange={(vertGridOpacity) => update("canvas", { vertGridOpacity })}
                  lineStyle={settings.canvas.vertGridStyle ?? "solid"}
                  onLineStyleChange={(vertGridStyle) => update("canvas", { vertGridStyle })}
                  onChange={(vertGridColor) => update("canvas", { vertGridColor })}
                />
              </div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label className="flex items-center gap-2 text-[#d4d8e2]">
                  <UiSwitch
                    aria-label="Horizontal grid lines"
                    checked={settings.canvas.horzGridLines}
                    onCheckedChange={(horzGridLines) => update("canvas", { horzGridLines })}
                  />
                  <span>Horizontal grid lines</span>
                </label>
                <ColorSwatch
                  label="Horizontal grid lines color"
                  value={settings.canvas.horzGridColor}
                  opacity={settings.canvas.horzGridOpacity ?? 1}
                  onOpacityChange={(horzGridOpacity) => update("canvas", { horzGridOpacity })}
                  lineStyle={settings.canvas.horzGridStyle ?? "solid"}
                  onLineStyleChange={(horzGridStyle) => update("canvas", { horzGridStyle })}
                  onChange={(horzGridColor) => update("canvas", { horzGridColor })}
                />
              </div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Crosshair</span>
                <ColorSwatch
                  label="Crosshair color"
                  value={settings.canvas.crosshairColor}
                  opacity={settings.canvas.crosshairOpacity ?? 1}
                  onOpacityChange={(crosshairOpacity) => update("canvas", { crosshairOpacity })}
                  lineStyle={settings.canvas.crosshairStyle ?? "dashed"}
                  onLineStyleChange={(crosshairStyle) => update("canvas", { crosshairStyle })}
                  onChange={(crosshairColor) => update("canvas", { crosshairColor })}
                />
              </div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label htmlFor="cfg-watermark" className="text-[#c8cdd9]">
                  Watermark
                </label>
                <UiSelect
                  id="cfg-watermark"
                  value={settings.canvas.watermark}
                  onChange={(e) =>
                    update("canvas", { watermark: e.target.value as WatermarkMode })
                  }
                  className={`${SELECT_CLS} w-44`}
                >
                  <option value="replay">Replay mode</option>
                  <option value="always">Always</option>
                  <option value="none">None</option>
                </UiSelect>
              </div>

              <div className={SECTION_HDR_CLS}>Scales</div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Text</span>
                <div className="flex items-center gap-2">
                  <ColorSwatch
                    label="Scales text color"
                    value={settings.canvas.scalesTextColor}
                    opacity={settings.canvas.scalesTextOpacity ?? 1}
                    onOpacityChange={(scalesTextOpacity) => update("canvas", { scalesTextOpacity })}
                    onChange={(scalesTextColor) => update("canvas", { scalesTextColor })}
                  />
                  <UiSelect
                    aria-label="Scales font size"
                    value={settings.canvas.scalesFontSize}
                    onChange={(e) =>
                      update("canvas", {
                        scalesFontSize: Number.parseInt(e.target.value, 10) || 12,
                      })
                    }
                    className={`${SELECT_CLS} w-24`}
                  >
                    {[10, 11, 12, 13, 14].map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                  </UiSelect>
                </div>
              </div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.canvas.scalesLinesVisible}
                    onChange={(e) => update("canvas", { scalesLinesVisible: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Lines</span>
                </label>
                <ColorSwatch
                  label="Scales border line color"
                  value={settings.canvas.scalesLineColor}
                  onChange={(scalesLineColor) => update("canvas", { scalesLineColor })}
                />
              </div>

              <div className={SECTION_HDR_CLS}>Buttons</div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Navigation</span>
                <VisibilitySelect
                  label="Navigation buttons visibility"
                  value={settings.canvas.navigationButtons}
                  onChange={(navigationButtons) => update("canvas", { navigationButtons })}
                />
              </div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <span className="text-[#c8cdd9]">Pane</span>
                <VisibilitySelect
                  label="Pane buttons visibility"
                  value={settings.canvas.paneButtons}
                  onChange={(paneButtons) => update("canvas", { paneButtons })}
                />
              </div>

              <div className={SECTION_HDR_CLS}>Margins</div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label htmlFor="cfg-margin-top" className="text-[#c8cdd9]">
                  Top
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="cfg-margin-top"
                    type="number"
                    min={0}
                    max={40}
                    value={settings.canvas.marginTopPct}
                    onChange={(e) =>
                      update("canvas", {
                        marginTopPct: Math.max(0, Math.min(40, Number.parseInt(e.target.value, 10) || 0)),
                      })
                    }
                    className={INPUT_NUM_CLS}
                  />
                  <span className="text-[#787e8d]">%</span>
                </div>
              </div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label htmlFor="cfg-margin-bottom" className="text-[#c8cdd9]">
                  Bottom
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="cfg-margin-bottom"
                    type="number"
                    min={0}
                    max={40}
                    value={settings.canvas.marginBottomPct}
                    onChange={(e) =>
                      update("canvas", {
                        marginBottomPct: Math.max(
                          0,
                          Math.min(40, Number.parseInt(e.target.value, 10) || 0),
                        ),
                      })
                    }
                    className={INPUT_NUM_CLS}
                  />
                  <span className="text-[#787e8d]">%</span>
                </div>
              </div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label htmlFor="cfg-margin-right" className="text-[#c8cdd9]">
                  Right
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="cfg-margin-right"
                    type="number"
                    min={0}
                    max={100}
                    value={settings.canvas.marginRightBars}
                    onChange={(e) =>
                      update("canvas", {
                        marginRightBars: Math.max(
                          0,
                          Math.min(100, Number.parseInt(e.target.value, 10) || 0),
                        ),
                      })
                    }
                    className={INPUT_NUM_CLS}
                  />
                  <span className="text-[#787e8d]">bars</span>
                </div>
              </div>
            </TabsPanel>

            {/* 5. TRADING */}
            <TabsPanel value="trading" className="space-y-3">
              <div className={SECTION_HDR_CLS}>General</div>

              <div>
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.trading.buySellButtons}
                    onChange={(e) => update("trading", { buySellButtons: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Buy/sell buttons</span>
                </label>
                <p className="mt-0.5 pl-6 text-[11px] text-[#787e8d]">
                  Displays buy and sell buttons directly on the chart
                </p>
              </div>

              <div>
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.trading.oneClickTrading}
                    onChange={(e) => update("trading", { oneClickTrading: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>One-click trading</span>
                </label>
                <p className="mt-0.5 pl-6 text-[11px] text-[#787e8d]">
                  Instantly place, edit, cancel paper orders, or close positions without confirmation
                </p>
              </div>

              <div className="grid grid-cols-[175px_1fr] items-start gap-2">
                <label className="flex items-center gap-2.5 pt-1 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.trading.executionSound}
                    onChange={(e) => update("trading", { executionSound: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Execution sound</span>
                </label>
                <div className="space-y-1.5">
                  <input
                    type="range"
                    aria-label="Execution sound volume"
                    min={0}
                    max={100}
                    disabled={!settings.trading.executionSound}
                    value={settings.trading.executionSoundVolume}
                    onChange={(e) =>
                      update("trading", {
                        executionSoundVolume: Number.parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="h-1.5 w-48 cursor-pointer accent-[#e4e4e7] disabled:opacity-40"
                  />
                  <UiSelect
                    aria-label="Execution sound tone"
                    disabled={!settings.trading.executionSound}
                    value={settings.trading.executionSoundName}
                    onChange={(e) => update("trading", { executionSoundName: e.target.value })}
                    className={`${SELECT_CLS} block w-48 disabled:opacity-45`}
                  >
                    <option value="Hand Bell">Hand Bell</option>
                    <option value="Soft Chime">Soft Chime</option>
                    <option value="Tick Click">Tick Click</option>
                    <option value="Desk Ping">Desk Ping</option>
                  </UiSelect>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.trading.showOnlyRejectionNotifications}
                  onChange={(e) =>
                    update("trading", { showOnlyRejectionNotifications: e.target.checked })
                  }
                  className={CHECKBOX_CLS}
                />
                <span>Show only rejection notifications</span>
              </label>

              <div className={SECTION_HDR_CLS}>Appearance</div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.trading.positionsAndOrders}
                  onChange={(e) => update("trading", { positionsAndOrders: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Positions and orders</span>
              </label>

              <div className="pl-6 space-y-2.5">
                <div>
                  <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                    <input
                      type="checkbox"
                      checked={settings.trading.reversePositionButton}
                      onChange={(e) =>
                        update("trading", { reversePositionButton: e.target.checked })
                      }
                      className={CHECKBOX_CLS}
                    />
                    <span>Reverse position button</span>
                  </label>
                  <p className="mt-0.5 pl-6 text-[11px] text-[#787e8d]">
                    Adds the reverse button next to the open position on the chart
                  </p>
                </div>

                <div className="grid grid-cols-[150px_1fr] items-center gap-2">
                  <span className="text-[#c8cdd9]">Trading controls</span>
                  <UiSelect
                    aria-label="Trading controls visibility"
                    value={settings.trading.tradingControls}
                    onChange={(e) =>
                      update("trading", {
                        tradingControls: e.target.value as "hover" | "always",
                      })
                    }
                    className={`${SELECT_CLS} w-44`}
                  >
                    <option value="hover">Visible on mouse over</option>
                    <option value="always">Always visible</option>
                  </UiSelect>
                </div>
              </div>

              <div>
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.trading.projectOrderForMarketOrders}
                    onChange={(e) =>
                      update("trading", { projectOrderForMarketOrders: e.target.checked })
                    }
                    className={CHECKBOX_CLS}
                  />
                  <span>Project order for market orders</span>
                </label>
                <p className="mt-0.5 pl-6 text-[11px] text-[#787e8d]">
                  Shows a projected order line on the chart before sending a market order
                </p>
              </div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.trading.profitAndLossValue}
                  onChange={(e) => update("trading", { profitAndLossValue: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Profit and loss value</span>
              </label>

              <div className="pl-6 space-y-2">
                <div className="grid grid-cols-[150px_1fr] items-center gap-2">
                  <span className="text-[#c8cdd9]">Positions</span>
                  <UiSelect
                    aria-label="Positions P&L unit"
                    value={settings.trading.pnlPositionsMode}
                    onChange={(e) =>
                      update("trading", {
                        pnlPositionsMode: e.target.value as PnlDisplayMode,
                      })
                    }
                    className={`${SELECT_CLS} w-32`}
                  >
                    <option value="money">Money</option>
                    <option value="ticks">Ticks</option>
                    <option value="percent">Percent</option>
                  </UiSelect>
                </div>
                <div className="grid grid-cols-[150px_1fr] items-center gap-2">
                  <span className="text-[#c8cdd9]">Brackets</span>
                  <UiSelect
                    aria-label="Brackets P&L unit"
                    value={settings.trading.pnlBracketsMode}
                    onChange={(e) =>
                      update("trading", {
                        pnlBracketsMode: e.target.value as PnlDisplayMode,
                      })
                    }
                    className={`${SELECT_CLS} w-32`}
                  >
                    <option value="money">Money</option>
                    <option value="ticks">Ticks</option>
                    <option value="percent">Percent</option>
                  </UiSelect>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.trading.executionMarks}
                  onChange={(e) => update("trading", { executionMarks: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Execution marks</span>
              </label>
            </TabsPanel>

            {/* 6. ALERTS */}
            <TabsPanel value="alerts" className="space-y-3">
              <div className={SECTION_HDR_CLS}>Chart Line Visibility</div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.alerts.alertLines}
                    onChange={(e) => update("alerts", { alertLines: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Alert lines</span>
                </label>
                <ColorSwatch
                  label="Alert line color"
                  value={settings.alerts.alertLineColor}
                  onChange={(alertLineColor) => update("alerts", { alertLineColor })}
                />
              </div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.alerts.onlyActiveAlerts}
                  onChange={(e) => update("alerts", { onlyActiveAlerts: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Only active alerts</span>
              </label>

              <div className={SECTION_HDR_CLS}>Notifications</div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.alerts.autoHideToasts}
                  onChange={(e) => update("alerts", { autoHideToasts: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Automatically hide toasts</span>
              </label>
            </TabsPanel>

            {/* 7. EVENTS */}
            <TabsPanel value="events" className="space-y-3">
              <div className={SECTION_HDR_CLS}>Events</div>

              <div className="grid grid-cols-[175px_1fr] items-center gap-2">
                <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                  <input
                    type="checkbox"
                    checked={settings.events.ideas}
                    onChange={(e) => update("events", { ideas: e.target.checked })}
                    className={CHECKBOX_CLS}
                  />
                  <span>Ideas</span>
                </label>
                <UiSelect
                  aria-label="Ideas filter"
                  disabled={!settings.events.ideas}
                  value={settings.events.ideasFilter}
                  onChange={(e) =>
                    update("events", {
                      ideasFilter: e.target.value as "all" | "following" | "mine",
                    })
                  }
                  className={`${SELECT_CLS} w-36 disabled:opacity-45`}
                >
                  <option value="all">All ideas</option>
                  <option value="following">Following</option>
                  <option value="mine">Mine</option>
                </UiSelect>
              </div>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.events.continuousContractSwitch}
                  onChange={(e) =>
                    update("events", { continuousContractSwitch: e.target.checked })
                  }
                  className={CHECKBOX_CLS}
                />
                <span>Continuous contract switch</span>
              </label>

              <label className="flex items-center gap-2.5 pl-6 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.events.contractSwitchBreaks}
                  onChange={(e) => update("events", { contractSwitchBreaks: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Contract switch breaks</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.events.latestNews}
                  onChange={(e) => update("events", { latestNews: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>Latest news</span>
              </label>

              <label className="flex items-center gap-2.5 text-[#d4d8e2]">
                <input
                  type="checkbox"
                  checked={settings.events.newsNotification}
                  onChange={(e) => update("events", { newsNotification: e.target.checked })}
                  className={CHECKBOX_CLS}
                />
                <span>News notification</span>
              </label>
            </TabsPanel>

            {/* 7b. APPEARANCE (Dark / Light / Custom theme colors) */}
            <TabsPanel value="appearance" className="space-y-5">
              <div>
                <div className={SECTION_HDR_CLS}>Appearance</div>
                <p className="mb-3 text-[12px] leading-relaxed text-[#9598a1]">
                  Switch between dark, light, system (follows OS theme), or your own custom colors across the app workspace.
                </p>
                <div role="radiogroup" aria-label="Theme mode" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {APP_THEME_PRESETS.map((preset) => {
                    const active = (appAppearance.mode ?? appAppearance.preset) === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          onAppAppearanceChange?.(getAppAppearanceForMode(preset.id))
                        }
                        className={
                          active
                            ? "flex flex-col gap-2 rounded-lg border border-white/30 bg-white/[0.08] p-3 text-left transition-colors"
                            : "flex flex-col gap-2 rounded-lg border border-white/[0.08] bg-[#16181f] p-3 text-left transition-colors hover:border-white/20"
                        }
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-medium text-[#f4f4f5]">
                            {preset.name}
                          </span>
                          <div className="flex items-center gap-1">
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-white/15"
                              style={{ backgroundColor: preset.colors.chromeBg }}
                            />
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-white/15"
                              style={{ backgroundColor: preset.colors.panelBg }}
                            />
                          </div>
                        </div>
                        <span className="text-[11px] text-[#8b8f9c]">{preset.description}</span>
                      </button>
                    );
                  })}
                  {(() => {
                    const systemActive = (appAppearance.mode ?? appAppearance.preset) === "system";
                    return (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={systemActive}
                        onClick={() =>
                          onAppAppearanceChange?.(getAppAppearanceForMode("system"))
                        }
                        className={
                          systemActive
                            ? "flex flex-col gap-2 rounded-lg border border-white/30 bg-white/[0.08] p-3 text-left transition-colors"
                            : "flex flex-col gap-2 rounded-lg border border-white/[0.08] bg-[#16181f] p-3 text-left transition-colors hover:border-white/20"
                        }
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-medium text-[#f4f4f5]">System</span>
                          <div className="flex items-center gap-1">
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-white/15"
                              style={{ background: "linear-gradient(135deg, #0e1014 50%, #f8f9fb 50%)" }}
                            />
                          </div>
                        </div>
                        <span className="text-[11px] text-[#8b8f9c]">Follow OS theme</span>
                      </button>
                    );
                  })()}
                  {(() => {
                    const customActive = (appAppearance.mode ?? appAppearance.preset) === "custom";
                    return (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={customActive}
                        onClick={() =>
                          onAppAppearanceChange?.(getAppAppearanceForMode("custom", appAppearance))
                        }
                        className={
                          customActive
                            ? "flex flex-col gap-2 rounded-lg border border-white/30 bg-white/[0.08] p-3 text-left transition-colors"
                            : "flex flex-col gap-2 rounded-lg border border-white/[0.08] bg-[#16181f] p-3 text-left transition-colors hover:border-white/20"
                        }
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[12px] font-medium text-[#f4f4f5]">Custom</span>
                          <div className="flex items-center gap-1">
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-white/15"
                              style={{ backgroundColor: appAppearance.chromeBg }}
                            />
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-white/15"
                              style={{ backgroundColor: appAppearance.accentColor }}
                            />
                          </div>
                        </div>
                        <span className="text-[11px] text-[#8b8f9c]">Choose your own colors</span>
                      </button>
                    );
                  })()}
                </div>
              </div>

              {(appAppearance.mode ?? appAppearance.preset) === "custom" && (
                <div className="space-y-2.5 border-t border-white/[0.08] pt-4">
                  <div className="flex items-center justify-between">
                    <div className={SECTION_HDR_CLS + " !mb-0"}>Custom Colors</div>
                    <UiButton
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        onAppAppearanceChange?.(
                          getAppAppearanceForMode("custom", getAppAppearanceForMode("dark")),
                        )
                      }
                    >
                      Reset to dark defaults
                    </UiButton>
                  </div>
                  {(
                    [
                      ["chromeBg", "Shell / Chrome background"],
                      ["panelBg", "Panels & sidebars"],
                      ["surfaceBg", "Modals & surfaces"],
                      ["borderColor", "Borders & dividers"],
                      ["accentColor", "Accent / highlight"],
                      ["textStrongColor", "Primary text"],
                      ["textColor", "Body text"],
                      ["mutedColor", "Muted text"],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key} className="flex items-center justify-between gap-3 py-1">
                      <span className="text-[12.5px] text-[#d1d4dc]">{label}</span>
                      <div className="flex items-center gap-2">
                        <ColorSwatch
                          label={label}
                          value={appAppearance[key]}
                          onChange={(nextHex) =>
                            onAppAppearanceChange?.({
                              ...getAppAppearanceForMode("custom", appAppearance),
                              [key]: nextHex,
                            })
                          }
                        />
                        <span className="w-[62px] font-mono text-[11px] text-[#8b8f9c]">
                          {appAppearance[key]}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsPanel>

            {/* 7c. MARKET DATA PROVIDERS */}
            <TabsPanel value="providers" className="space-y-4">
              <div>
                <div className={SECTION_HDR_CLS}>Built-in Free Feeds</div>
                <div className="space-y-2">
                  {MARKET_DATA_PROVIDERS.filter((p) => p.category === "builtin").map((prov) => (
                    <div
                      key={prov.id}
                      className="flex items-center justify-between gap-3 rounded-[6px] border border-white/[0.08] bg-white/[0.02] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: prov.badgeColor }}
                          />
                          <span className="text-[13px] font-medium text-[#f0f3fa]">{prov.name}</span>
                          <span className="text-[10px] text-[#6b7280]">
                            {prov.shortTag}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#868993]">{prov.subscriptionNote}</p>
                      </div>
                      <span className="shrink-0 text-[11px] font-medium text-emerald-400">
                        Free · Ready
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className={SECTION_HDR_CLS}>Subscription &amp; API Key Providers</div>
                <p className="mb-2.5 text-[11px] text-[#868993]">
                  v0.1 ships offline Paper Sim, Kraken, and Coinbase feeds. Subscription adapters and OS Keychain (keyring-rs) storage arrive in v0.2 — any credentials entered here stay in memory for the current session only and are never written in plaintext to disk.
                </p>
                <div className="space-y-2">
                  {MARKET_DATA_PROVIDERS.filter((p) => p.category === "subscription").map((prov) => {
                    const configured = isProviderConfigured(prov.id, providerConfigs);
                    const isOpen = expandedProvider === prov.id;
                    const draft = getDraftForProvider(prov.id);

                    return (
                      <div
                        key={prov.id}
                        className={
                          isOpen
                            ? "rounded-[6px] border border-white/[0.15] bg-white/[0.03]"
                            : "rounded-[6px] border border-white/[0.08] bg-white/[0.02]"
                        }
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedProvider(isOpen ? null : prov.id)}
                          aria-expanded={isOpen}
                          className="flex w-full items-center justify-between gap-2 rounded-[6px] px-3 py-2.5 text-left transition-colors hover:bg-white/[0.03] focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/50"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: prov.badgeColor }}
                              />
                              <span className="text-[13px] font-medium text-[#f0f3fa]">{prov.name}</span>
                              <span className="text-[10px] text-[#6b7280]">
                                {prov.shortTag}
                              </span>
                              <span className="text-[10px] text-[#787e8d]">
                                {prov.assetClasses.slice(0, 3).join(" · ")}
                              </span>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {configured ? (
                              <span className="text-[10px] font-medium text-emerald-400">
                                Configured
                              </span>
                            ) : (
                              <span className="text-[10px] text-[#9ca3af]">
                                Subscription required
                              </span>
                            )}
                            <span className="text-[11px] text-[#868993]">{isOpen ? "▴" : "▾"}</span>
                          </div>
                        </button>

                        {isOpen && (
                          <div className="space-y-2.5 border-t border-white/[0.06] px-3 pb-3 pt-2.5">
                            <p className="text-[11px] leading-relaxed text-[#9598a1]">
                              {prov.subscriptionNote}
                            </p>
                            <div className="space-y-2">
                              {prov.fields.map((field) => (
                                <label key={field.key} className="block space-y-1">
                                  <span className="text-[11px] font-medium text-[#b2b5be]">
                                    {field.label}
                                    {field.required ? " *" : ""}
                                  </span>
                                  <input
                                    type={field.secret ? "password" : "text"}
                                    aria-label={`${prov.name} ${field.label}`}
                                    placeholder={field.placeholder}
                                    value={String(draft[field.key] ?? "")}
                                    onChange={(e) => setDraftField(prov.id, field.key, e.target.value)}
                                    className="h-[30px] w-full rounded-[6px] border border-white/[0.09] bg-[#0d0f14] px-2.5 font-mono text-[12px] text-[#f0f3fa] placeholder:text-[#5c6270] focus:border-white/30 focus:outline-none"
                                  />
                                </label>
                              ))}
                            </div>
                            <div className="flex items-center justify-between pt-1">
                              <div className="text-[11px] text-emerald-400">
                                {savedNoticeId === prov.id ? "Saved in memory for this session only" : ""}
                              </div>
                              <div className="flex items-center gap-2">
                                {configured && (
                                  <button
                                    type="button"
                                    onClick={() => handleDisconnectProvider(prov.id)}
                                    className="h-7 rounded-md border border-[#3a262c] bg-[#24161a] px-2.5 text-[11px] font-medium text-[#f27983] hover:bg-[#331b21]"
                                  >
                                    Remove
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleSaveProvider(prov.id)}
                                  className="h-7 rounded-md bg-[#ededed] px-3 text-[11px] font-semibold text-[#0d0f12] hover:bg-white"
                                >
                                  Save {prov.shortTag}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </TabsPanel>

            {/* 8. WORKSPACE DISPLAY (uses shadcn.io/ui-patterned UiSwitch over @ui-sdk/react) */}
            <TabsPanel value="display" className="space-y-0">
              <div className={`${SECTION_HDR_CLS} pb-2`}>Workspace Display</div>
              <UiSettingRow
                labelId="compact-density-label"
                label="Compact Orderflow Table Density"
                description="Use tighter row height in DOM Ladder, Time & Sales, and execution tables."
                control={
                  <UiSwitch
                    checked={compactDensity}
                    onCheckedChange={onCompactDensityChange}
                    aria-labelledby="compact-density-label"
                  />
                }
              />
              <UiSettingRow
                labelId="prov-overlay-label"
                label="Show Active 5-Tier Provenance Badge"
                description="Display feed fidelity and tick-aggregation provenance in the workspace chrome."
                control={
                  <UiSwitch
                    checked={showProvenanceOverlay}
                    onCheckedChange={onShowProvenanceOverlayChange}
                    aria-labelledby="prov-overlay-label"
                  />
                }
              />
            </TabsPanel>

            {/* 8b. UPDATES */}
            <TabsPanel value="updates" className="space-y-4">
              <div className={SECTION_HDR_CLS}>Application Updates</div>

              {(() => {
                const version = appUpdates?.currentVersion ?? "0.1.0";
                const platformLabel = appUpdates?.platformLabel ?? "Desktop";
                const releasesUrl = appUpdates?.releasesUrl ?? AVALON_RELEASES_URL;
                const status = appUpdates?.status ?? "idle";
                const available = appUpdates?.available ?? null;
                const progress = appUpdates?.progress ?? null;
                const busy = isUpdateBusy(status);
                const isInstalling =
                  status === "downloading" || status === "installing" || status === "restarting";
                const pct = progress?.percent ?? null;
                const publishedLabel = formatReleaseDate(available?.publishedAt ?? null);
                const lastCheckedLabel = formatLastChecked(
                  appUpdates?.preferences.lastCheckedAt ?? null,
                );

                return (
                  <>
                    {/* Version & Check Card */}
                    <div className="rounded-lg border border-[var(--app-border,#252830)] bg-[var(--app-panel-bg,#12141a)] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-semibold text-[var(--app-text-strong,#f4f4f5)]">
                              Avalon
                            </span>
                            <span className="rounded bg-[var(--app-hover-bg,#1f222a)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--app-text-strong,#f4f4f5)]">
                              v{version}
                            </span>
                            <span className="text-[11px] text-[var(--app-muted,#9ca3af)]">
                              {platformLabel}
                            </span>
                          </div>
                          <div className="text-[11.5px] text-[var(--app-muted,#9ca3af)]">
                            Last checked: {lastCheckedLabel} · Channel: GitHub Releases (macOS &amp; Windows)
                          </div>
                        </div>

                        <UiButton
                          variant="secondary"
                          size="sm"
                          disabled={busy || !appUpdates}
                          onClick={() => {
                            void appUpdates?.onCheckForUpdates();
                          }}
                        >
                          {status === "checking" ? "Checking…" : "Check for Updates"}
                        </UiButton>
                      </div>

                      {/* Status Banner: Up to date */}
                      {status === "up_to_date" && (
                        <div
                          role="status"
                          className="mt-3.5 flex items-center gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-500"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 16 16"
                            className="h-3.5 w-3.5 shrink-0"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                          >
                            <path d="M3.2 8.4 6.4 11.5 12.8 4.8" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          <span>
                            {appUpdates?.message || "You are running the latest version of Avalon."}
                          </span>
                        </div>
                      )}

                      {/* Status Banner: Update Available / Downloading / Installing */}
                      {available && (status === "available" || isInstalling) && (
                        <div className="mt-3.5 space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] font-semibold text-[var(--app-text-strong,#f4f4f5)]">
                                Update Available
                              </span>
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-500">
                                v{version} → v{available.version}
                              </span>
                              {publishedLabel && (
                                <span className="text-[11px] text-[var(--app-muted,#9ca3af)]">
                                  {publishedLabel}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {!isInstalling && (
                                <UiButton
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => appUpdates?.onSkipVersion(available.version)}
                                >
                                  Skip
                                </UiButton>
                              )}
                              <UiButton
                                variant="default"
                                size="sm"
                                disabled={isInstalling}
                                onClick={() => {
                                  void appUpdates?.onInstallUpdate();
                                }}
                              >
                                {status === "restarting"
                                  ? "Restarting…"
                                  : status === "installing"
                                    ? "Installing…"
                                    : status === "downloading"
                                      ? "Downloading…"
                                      : "Update & Restart"}
                              </UiButton>
                            </div>
                          </div>

                          <div className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-md border border-[var(--app-border,#23262f)] bg-[var(--app-input-bg,#0d0f14)] px-3 py-2 text-[12px] leading-relaxed text-[var(--app-text,#d1d4dc)]">
                            {available.releaseNotes?.trim() ||
                              `Avalon v${available.version} is ready to download and install.`}
                          </div>

                          {isInstalling && (
                            <div role="status" aria-live="polite" className="space-y-1.5">
                              <div className="flex items-center justify-between text-[11.5px]">
                                <span className="text-[var(--app-text-strong,#f4f4f5)]">
                                  {progress?.message || "Downloading update…"}
                                </span>
                                <span className="font-mono tabular-nums text-[var(--app-muted,#9ca3af)]">
                                  {pct !== null
                                    ? `${pct}%`
                                    : progress && progress.downloadedBytes > 0
                                      ? formatUpdateBytes(progress.downloadedBytes)
                                      : "Working…"}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--app-border,#252830)]">
                                <div
                                  className={
                                    pct !== null
                                      ? "h-full rounded-full bg-emerald-500 transition-[width] duration-150"
                                      : "h-full w-2/5 animate-pulse rounded-full bg-emerald-500"
                                  }
                                  style={
                                    pct !== null
                                      ? { width: `${Math.max(4, Math.min(100, pct))}%` }
                                      : undefined
                                  }
                                />
                              </div>
                              {progress && progress.downloadedBytes > 0 && progress.totalBytes && (
                                <div className="text-[11px] tabular-nums text-[var(--app-muted,#9ca3af)]">
                                  {formatUpdateBytes(progress.downloadedBytes)} /{" "}
                                  {formatUpdateBytes(progress.totalBytes)}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Status Banner: Error */}
                      {appUpdates?.error && (
                        <div
                          role="alert"
                          className="mt-3.5 rounded-md border border-[var(--app-destructive-border,#47252c)] bg-[var(--app-destructive-bg,#2a151a)] px-3 py-2 text-[12px] text-[var(--app-destructive-text,#f27983)]"
                        >
                          {appUpdates.error}
                        </div>
                      )}

                      {/* Browser preview note */}
                      {appUpdates && !appUpdates.isDesktopApp && status === "idle" && (
                        <div className="mt-3.5 rounded-md border border-[var(--app-border,#252830)] bg-[var(--app-input-bg,#0d0f14)] px-3 py-2 text-[11.5px] text-[var(--app-muted,#9ca3af)]">
                          Automatic in-app downloads and restarts run inside the Avalon desktop app for macOS and Windows.
                        </div>
                      )}
                    </div>

                    {/* Update Preferences */}
                    <div className="space-y-0">
                      <div className={`${SECTION_HDR_CLS} pb-1`}>Preferences</div>
                      <UiSettingRow
                        labelId="auto-check-updates-label"
                        label="Check for updates automatically"
                        description="Automatically check GitHub Releases on launch and prompt when a new macOS or Windows release is available."
                        control={
                          <UiSwitch
                            checked={appUpdates?.preferences.autoCheckOnStartup ?? true}
                            onCheckedChange={(checked) => appUpdates?.onSetAutoCheck(checked)}
                            aria-labelledby="auto-check-updates-label"
                            disabled={!appUpdates}
                          />
                        }
                      />

                      {appUpdates?.preferences.skippedVersion && (
                        <UiSettingRow
                          labelId="skipped-update-version-label"
                          label={`Skipped version v${appUpdates.preferences.skippedVersion}`}
                          description="Startup prompts are paused for this version. Reset to be notified again."
                          control={
                            <UiButton
                              variant="outline"
                              size="sm"
                              onClick={() => appUpdates.onClearSkippedVersion()}
                            >
                              Reset
                            </UiButton>
                          }
                        />
                      )}
                    </div>

                    {/* Release Links */}
                    <div className="flex items-center justify-between rounded-lg border border-[var(--app-border,#252830)] bg-[var(--app-panel-bg,#12141a)] px-3.5 py-2.5 text-[12px]">
                      <span className="text-[var(--app-muted,#9ca3af)]">
                        Download installers &amp; release notes directly
                      </span>
                      <a
                        href={releasesUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-medium text-[var(--app-text-strong,#f4f4f5)] underline decoration-[var(--app-border,#3c414f)] underline-offset-4 hover:decoration-current"
                      >
                        GitHub Releases →
                      </a>
                    </div>
                  </>
                );
              })()}
            </TabsPanel>

            {/* 8b. BETA FEATURES (MOBILE COMPANION) */}
            <TabsPanel value="beta" className="space-y-4">
              <div className={SECTION_HDR_CLS}>Beta Features</div>
              <div className="rounded-lg border border-[var(--app-border,#252830)] bg-[var(--app-panel-bg,#12141a)] p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--app-text-strong,#f4f4f5)]">
                      <span>Mobile Companion</span>
                      <span className="rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-amber-500">
                        Beta
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--app-muted,#9ca3af)]">
                      Host a local mobile web app on your Wi-Fi network. Starts off by default.
                    </p>
                  </div>
                  <UiSwitch
                    aria-label="Enable Mobile Companion Server"
                    checked={Boolean(mobileServerStatus?.running)}
                    disabled={mobileServerBusy}
                    onCheckedChange={(checked: boolean) => {
                      if (checked) onStartMobileServer?.();
                      else onStopMobileServer?.();
                    }}
                  />
                </div>

                {mobileServerError && (
                  <div className="mt-3 rounded border border-rose-500/40 bg-rose-950/40 px-3 py-2 font-mono text-[11px] text-rose-200">
                    {mobileServerError}
                  </div>
                )}

                {mobileServerStatus?.running && mobileServerStatus.url ? (() => {
                  const qr = encodeQrMatrix(mobileServerStatus.url);
                  const path = qrMatrixToSvgPath(qr);
                  const vb = qr.size + 8;
                  return (
                    <div className="mt-4 flex flex-col items-center gap-4 border-t border-[var(--app-border,#252830)] pt-4 sm:flex-row sm:items-start">
                      <div className="shrink-0 rounded-xl bg-white p-3 shadow-lg">
                        <svg
                          role="img"
                          aria-label={`QR code for ${mobileServerStatus.url}`}
                          viewBox={`-4 -4 ${vb} ${vb}`}
                          width={176}
                          height={176}
                          shapeRendering="crispEdges"
                        >
                          <rect x={-4} y={-4} width={vb} height={vb} fill="#ffffff" />
                          <path d={path} fill="#0b0e14" />
                        </svg>
                      </div>
                      <div className="min-w-0 flex-1 space-y-3">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-500">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Running on {mobileServerStatus.lan_ip}:{mobileServerStatus.port}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-alt,#0b0e14)] px-2.5 py-1.5">
                          <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--app-text-strong,#e6e8ee)]">
                            {mobileServerStatus.url}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              if (navigator.clipboard?.writeText) {
                                void navigator.clipboard.writeText(mobileServerStatus.url).catch(() => {});
                                setCopiedMobileUrl(true);
                                window.setTimeout(() => setCopiedMobileUrl(false), 1600);
                              }
                            }}
                            className="shrink-0 rounded border border-[var(--app-border,#313748)] bg-[var(--app-panel-bg,#232836)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--app-text-strong,#f4f4f5)] hover:opacity-85"
                          >
                            {copiedMobileUrl ? "Copied" : "Copy"}
                          </button>
                        </div>
                        <ol className="list-decimal space-y-1 pl-4 text-[12px] text-[var(--app-muted,#9ca3af)]">
                          <li>Connect your phone to the same Wi-Fi network as this computer.</li>
                          <li>Scan the QR code with your phone camera to open Avalon Mobile.</li>
                          <li>
                            Save it as an app: in Safari tap <strong className="font-semibold text-[var(--app-text-strong,#e6e8ee)]">Share → Add to Home Screen</strong>, or in Chrome tap <strong className="font-semibold text-[var(--app-text-strong,#e6e8ee)]">Install app</strong>.
                          </li>
                        </ol>
                      </div>
                    </div>
                  );
                })() : (
                  <div className="mt-3 border-t border-[var(--app-border,#252830)] pt-3 text-[12px] text-[var(--app-muted,#9ca3af)]">
                    Turn on the switch above to start the local server and generate a QR code for your phone.
                  </div>
                )}
              </div>

              {/* Remote 24/7 Avalon Node (Heatmap History + Discord Price Alerts) */}
              <div className="rounded-lg border border-[var(--app-border,#252830)] bg-[var(--app-panel-bg,#12141a)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--app-text-strong,#f4f4f5)]">
                      <span>Remote Server (Heatmap &amp; Discord Alerts)</span>
                      <span className="rounded border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-amber-500">
                        Beta
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--app-muted,#9ca3af)]">
                      Connect to your always-on server over LAN or Tailscale to load recorded heatmap history and send 24/7 Discord price alerts.
                    </p>
                  </div>
                  {remoteNodeStatus?.connected && (
                    <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-500">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Connected
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="cfg-remote-node-url" className="block text-[11px] font-medium text-[var(--app-muted,#9ca3af)]">
                    Server URL (LAN or Tailscale)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="cfg-remote-node-url"
                      type="text"
                      placeholder="http://192.168.8.229:3848"
                      value={draftNodeUrl}
                      onChange={(e) => setDraftNodeUrl(e.target.value)}
                      className="h-[32px] min-w-0 flex-1 rounded-[6px] border border-[var(--app-border,#252830)] bg-[var(--app-input-bg,#0d0f14)] px-2.5 font-mono text-xs text-[var(--app-text-strong,#f4f4f5)] outline-none focus:border-[var(--app-accent,#2962ff)]"
                    />
                    <button
                      type="button"
                      onClick={() => onSaveRemoteNodeUrl?.(draftNodeUrl)}
                      className="h-[32px] shrink-0 rounded-[6px] bg-[#2962ff] px-3 text-xs font-medium text-white hover:bg-[#1e53e5]"
                    >
                      Connect
                    </button>
                  </div>
                  {remoteNodeStatus?.connected && (
                    <div className="font-mono text-[11px] leading-relaxed text-[var(--app-muted,#9ca3af)]">
                      Host: <strong className="text-[var(--app-text-strong,#f4f4f5)]">{remoteNodeStatus.hostname || "avalon-node"}</strong> · Heatmap: <strong className="text-[var(--app-text-strong,#f4f4f5)]">{(remoteNodeStatus.heatmapRows ?? 0).toLocaleString()}</strong> · Trades: <strong className="text-[var(--app-text-strong,#f4f4f5)]">{(remoteNodeStatus.tradeRows ?? 0).toLocaleString()}</strong> · GEX: <strong className="text-[var(--app-text-strong,#f4f4f5)]">{(remoteNodeStatus.gexRows ?? 0).toLocaleString()}</strong> · Candles: <strong className="text-[var(--app-text-strong,#f4f4f5)]">{(remoteNodeStatus.candleRows ?? 0).toLocaleString()}</strong> · Alerts: <strong className="text-[var(--app-text-strong,#f4f4f5)]">{remoteNodeStatus.activeAlerts ?? 0}</strong> · Discord: <strong className={remoteNodeStatus.discordConfigured ? "text-emerald-500" : "text-amber-500"}>{remoteNodeStatus.discordConfigured ? "Ready" : "Not set"}</strong>
                    </div>
                  )}
                  {remoteNodeStatus?.error && (
                    <div className="rounded border border-rose-500/40 bg-rose-950/30 px-2.5 py-1.5 font-mono text-[11px] text-rose-300">
                      {remoteNodeStatus.error}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 border-t border-[var(--app-border,#252830)] pt-3">
                  <label htmlFor="cfg-discord-webhook" className="block text-[11px] font-medium text-[var(--app-muted,#9ca3af)]">
                    Discord Webhook URL (saved on your server, not in browser storage)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="cfg-discord-webhook"
                      type="password"
                      placeholder="https://discord.com/api/webhooks/..."
                      value={draftDiscordWebhook}
                      onChange={(e) => setDraftDiscordWebhook(e.target.value)}
                      className="h-[32px] min-w-0 flex-1 rounded-[6px] border border-[var(--app-border,#252830)] bg-[var(--app-input-bg,#0d0f14)] px-2.5 font-mono text-xs text-[var(--app-text-strong,#f4f4f5)] outline-none focus:border-[var(--app-accent,#2962ff)]"
                    />
                    <button
                      type="button"
                      disabled={discordBusy || !draftNodeUrl.trim()}
                      onClick={() => {
                        if (!onSaveRemoteDiscordWebhook) return;
                        setDiscordBusy(true);
                        setDiscordNotice(null);
                        void Promise.resolve(onSaveRemoteDiscordWebhook(draftDiscordWebhook))
                          .then(() => {
                            setDraftDiscordWebhook("");
                            setDiscordNotice("Discord webhook saved on server.");
                          })
                          .catch((err) => setDiscordNotice(String(err)))
                          .finally(() => setDiscordBusy(false));
                      }}
                      className="h-[32px] shrink-0 rounded-[6px] border border-[var(--app-border,#313748)] bg-[var(--app-surface-alt,#232836)] px-3 text-xs font-medium text-[var(--app-text-strong,#f4f4f5)] hover:opacity-85 disabled:opacity-40"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={discordBusy || !draftNodeUrl.trim()}
                      onClick={() => {
                        if (!onTestRemoteDiscord) return;
                        setDiscordBusy(true);
                        setDiscordNotice(null);
                        void Promise.resolve(onTestRemoteDiscord(draftDiscordWebhook || undefined))
                          .then(() => setDiscordNotice("Test alert sent to Discord."))
                          .catch((err) => setDiscordNotice(String(err)))
                          .finally(() => setDiscordBusy(false));
                      }}
                      className="h-[32px] shrink-0 rounded-[6px] border border-emerald-500/40 bg-emerald-500/15 px-3 text-xs font-medium text-emerald-500 hover:bg-emerald-500/25 disabled:opacity-40"
                    >
                      Test
                    </button>
                  </div>
                  {discordNotice && (
                    <div className="font-mono text-[11px] text-[var(--app-text-strong,#e6e8ee)]">
                      {discordNotice}
                    </div>
                  )}
                </div>
              </div>
            </TabsPanel>

            {/* 9. SAFETY & OFFLINE BOOT */}
            <TabsPanel value="safety" className="space-y-2.5 font-mono text-xs">
              <div className={SECTION_HDR_CLS}>Local-First Safety Invariants (SV-01)</div>
              <div className="flex items-center justify-between rounded-lg border border-[#23262f] bg-[#181a20] px-3 py-2">
                <span className="text-[#9aa1b2]">updates.checkOnStartup</span>
                <span className="text-emerald-400">
                  {String(bootConfig.updates_check_on_startup)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-[#23262f] bg-[#181a20] px-3 py-2">
                <span className="text-[#9aa1b2]">execution.liveArmed</span>
                <span className="text-amber-300">{String(bootConfig.live_armed)}</span>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-[#23262f] bg-[#181a20] px-3 py-2">
                <span className="text-[#9aa1b2]">network.offlineMode</span>
                <span className="text-emerald-400">{String(bootConfig.offline_mode)}</span>
              </div>
            </TabsPanel>

            <TabsPanel value="mcp" className="space-y-3">
              <p className="text-xs text-[var(--app-text,#d1d4dc)]">
                Connect a local AI client over stdio to read saved research and market data or evaluate studies.
              </p>
              <UiSettingRow
                labelId="avalon-mcp-enable-label"
                label="Enable local avalon-mcp"
                description={desktop ? "Applies immediately and is off by default." : "Available in the Avalon desktop app."}
                control={
                  <UiSwitch
                    aria-labelledby="avalon-mcp-enable-label"
                    checked={mcpSettings?.enabled ?? false}
                    disabled={!mcpSettings || mcpPending}
                    onCheckedChange={setLocalMcpEnabled}
                  />
                }
              />
              {mcpSnippet && (
                <div className="space-y-2 rounded-lg border border-[var(--app-border,#2a2e39)] bg-[var(--app-panel-bg,#11141c)] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--app-text-strong,#f4f4f5)]">
                      MCP client config
                    </span>
                    <UiButton
                      variant="secondary"
                      size="sm"
                      disabled={!mcpSettings?.enabled || mcpPending}
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(mcpSnippet);
                          setMcpNotice("Copied MCP config JSON.");
                        } catch {
                          setMcpNotice("Could not write to clipboard.");
                        }
                      }}
                    >
                      Copy MCP config
                    </UiButton>
                  </div>
                  <p className="text-xs text-[var(--app-text,#d1d4dc)]">
                    Install avalon-mcp where your client can find it, or enter the full path to the executable in the command field.
                  </p>
                  <pre className="overflow-x-auto rounded-md border border-[var(--app-border,#2a2e39)] bg-[var(--app-surface-bg,#16181f)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--app-text,#d1d4dc)]">
                    {mcpSnippet}
                  </pre>
                </div>
              )}
              {mcpNotice && (
                <p role="status" className="text-xs text-[var(--app-text,#d1d4dc)]">{mcpNotice}</p>
              )}
            </TabsPanel>
          </div>
        </Tabs>

        {/* Footer: Template ▾ on left, Cancel + Ok on right */}
        <div className="relative flex h-14 shrink-0 items-center justify-between border-t border-[#23262f] px-5">
          <div className="relative">
            <Button
              type="button"
              onClick={() => {
                setTemplateMenuOpen((v) => !v);
              }}
              aria-expanded={templateMenuOpen}
              className="flex h-8 items-center gap-2 rounded-lg border border-[#323642] bg-[#181a20] px-3 text-xs font-medium text-[#e6e8ee] hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-white/50"
            >
              <span>Template</span>
              <span className="text-[10px] text-[#9aa1b2]">{templateMenuOpen ? "▴" : "▾"}</span>
            </Button>

            {templateMenuOpen && (
              <div
                role="menu"
                aria-label="Chart settings templates"
                className="absolute bottom-10 left-0 z-50 w-52 rounded-lg border border-[#2b2f3b] bg-[#181a20] py-1.5 text-xs text-[#d4d8e2] shadow-2xl"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (onApplyDefaults) {
                      onApplyDefaults();
                    } else {
                      onSettingsChange(cloneChartSettings(DEFAULT_CHART_SETTINGS));
                    }
                    setTemplateMenuOpen(false);
                  }}
                  className="flex w-full items-center px-3 py-1.5 text-left hover:bg-[#252936]"
                >
                  Apply defaults
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setTemplateMenuOpen(false);
                    setSaveTemplateName("");
                    setOverwriteTarget(null);
                    setSaveModalOpen(true);
                  }}
                  className="flex w-full items-center px-3 py-1.5 text-left hover:bg-[#252936]"
                >
                  Save template...
                </button>

                <div className="my-1 h-px bg-[#272b36]" aria-hidden="true" />

                {templates.length === 0 ? (
                  <div className="px-3 py-1.5 text-[11px] text-[#787e8d]">
                    No saved templates
                  </div>
                ) : (
                  templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between gap-1 px-1.5 py-0.5 hover:bg-[#252936]"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          if (onApplyTemplate) {
                            onApplyTemplate(tpl);
                          } else {
                            onSettingsChange(cloneChartSettings(tpl.settings));
                          }
                          setTemplateMenuOpen(false);
                        }}
                        className="min-w-0 flex-1 truncate rounded px-1.5 py-1 text-left text-[#d4d8e2] hover:text-white"
                      >
                        {tpl.name}
                      </button>
                      {onDeleteTemplate && (
                        <button
                          type="button"
                          aria-label={`Delete template ${tpl.name}`}
                          title={`Delete template ${tpl.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteTemplate(tpl.id);
                          }}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#787e8d] transition-colors hover:bg-white/[0.08] hover:text-[#f27983] focus-visible:outline focus-visible:outline-1 focus-visible:outline-white/50"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 16 16"
                            className="h-3.5 w-3.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                          >
                            <path
                              d="M2.5 4.5h11M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M12 4.5l-.6 8.1a1 1 0 0 1-1 .9H5.6a1 1 0 0 1-1-.9L4 4.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              onClick={handleCancel}
              className="flex h-8 items-center justify-center rounded-md border border-[#363a45] bg-transparent px-4 text-xs font-medium text-[#d1d4dc] hover:bg-[#2a2e39] hover:text-white focus-visible:outline-2 focus-visible:outline-white/50"
            >
              Cancel
            </Button>
            <DialogClose className="flex h-8 items-center justify-center rounded-md bg-[#ededed] px-5 text-xs font-semibold text-[#0d0f12] hover:bg-white focus-visible:outline-2 focus-visible:outline-white/50">
              Ok
            </DialogClose>
          </div>
        </div>

        {/* Save Template Modal (names template & confirms override if name exists) */}
      </DialogContent>
    </Dialog>

    {/* Save Template sub-dialog rendered as a sibling of Settings Dialog so fixed positioning is viewport-relative */}
    <Dialog
      open={saveModalOpen}
      onOpenChange={(nextOpen) => {
        setSaveModalOpen(nextOpen);
        if (!nextOpen) {
          setSaveTemplateName("");
          setOverwriteTarget(null);
        }
      }}
    >
      <DialogBackdrop className="fixed inset-0 z-[60] bg-transparent" />
      <DialogContent
        aria-label="Save chart template"
        style={saveModalDrag.dialogStyle}
        className="fixed left-1/2 top-1/2 z-[60] flex w-[380px] max-w-[92vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[10px] border border-white/[0.16] bg-[var(--app-surface-bg,#1e222d)] text-[#d1d4dc] shadow-[0_24px_64px_rgba(0,0,0,0.75)]"
      >
        <div
          {...saveModalDrag.dragHandleProps}
          className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5"
        >
          <div>
            <DialogTitle className="text-[15px] font-semibold tracking-tight text-[#f1f3f8]">
              Save Template
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11px] text-[#868c9b]">
              Save your current chart settings locally.
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Close save template dialog"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#9aa1b2] hover:bg-white/[0.06] hover:text-white focus-visible:outline-2 focus-visible:outline-white/50"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <path d="M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5" strokeLinecap="round" />
            </svg>
          </DialogClose>
        </div>

        <div className="space-y-3 px-5 py-4">
          <div>
            <label
              htmlFor="save-chart-template-name"
              className="mb-1.5 block text-[12px] font-medium text-[#c8cdd9]"
            >
              Template name
            </label>
            <UiInput
              id="save-chart-template-name"
              placeholder="Enter template name"
              value={saveTemplateName}
              autoFocus
              className="h-9 border-white/25 bg-[var(--app-input-bg,#0b0d12)] text-[13px] placeholder:text-[#7c8394] focus:border-white/55"
              onChange={(e) => {
                setSaveTemplateName(e.target.value);
                if (overwriteTarget) setOverwriteTarget(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (overwriteTarget) {
                    handleConfirmOverwriteTemplate();
                  } else {
                    handleSaveTemplateAttempt();
                  }
                }
              }}
            />
          </div>

          {overwriteTarget && (
            <div
              role="alert"
              className="rounded-lg border border-amber-500/35 bg-amber-500/12 px-3 py-2 text-[12px]"
            >
              A template named{" "}
              <span className="font-semibold">"{overwriteTarget.name}"</span> already
              exists. Override the existing template?
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/[0.08] px-5 py-3">
          <UiButton
            variant="outline"
            size="sm"
            onClick={() => {
              if (overwriteTarget) {
                setOverwriteTarget(null);
              } else {
                setSaveModalOpen(false);
              }
            }}
          >
            Cancel
          </UiButton>
          {overwriteTarget ? (
            <UiButton
              variant="default"
              size="sm"
              onClick={handleConfirmOverwriteTemplate}
            >
              Confirm
            </UiButton>
          ) : (
            <UiButton
              variant="default"
              size="sm"
              disabled={!saveTemplateName.trim()}
              onClick={handleSaveTemplateAttempt}
            >
              Save
            </UiButton>
          )}
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
