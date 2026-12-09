import { parseColorWithOpacity } from "@avalon/ui-chrome";

export const DEFAULT_TPO_SETTINGS = {
  valueArea: 70,
  blockMinutes: 30,
  letters: true,
  pocLine: true,
  valueAreaLines: true,
  intradayOnly: false,
  periodGradient: true,
  cellGrid: true,
  outsideColor: "#363348",
  valueAreaColor: "#575175",
  pocColor: "#82485b",
  letterColor: "#f1edf8",
  pocLineColor: "#da829b",
  valueAreaLineColor: "#a099ba",
  // OpenMarket Market Profile structure & level upgrades
  showInitialBalance: true,
  ibMinutes: 60,
  showIbLines: false,
  showPoorExtremes: true,
  showSinglePrints: true,
  showPriorSessionLevels: false,
  nakedPocExtension: false,
  showMidpoint: false,
  fillValueArea: false,
  highlightStartEnd: false,
  showDayType: false,
};

export type TpoSettings = typeof DEFAULT_TPO_SETTINGS;
export const TPO_COLOR_FIELDS = [
  ["outsideColor", "Outside value area"],
  ["valueAreaColor", "Inside value area"],
  ["pocColor", "Point of control blocks"],
  ["letterColor", "Letters"],
  ["pocLineColor", "Point of control line"],
  ["valueAreaLineColor", "Value area lines"],
] as const;

export function loadTpoSettings(): TpoSettings {
  const settings = { ...DEFAULT_TPO_SETTINGS };
  try {
    const saved = JSON.parse(localStorage.getItem("avalon.tpo.settings") ?? "{}");
    if (!saved || typeof saved !== "object") return settings;
    for (const [key] of TPO_COLOR_FIELDS) {
      if (
        typeof saved[key] === "string" &&
        (parseColorWithOpacity(saved[key]) !== null ||
          (typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("color", saved[key])))
      ) {
        settings[key] = saved[key];
      }
    }
    for (const key of [
      "letters",
      "pocLine",
      "valueAreaLines",
      "intradayOnly",
      "periodGradient",
      "cellGrid",
      "showInitialBalance",
      "showIbLines",
      "showPoorExtremes",
      "showSinglePrints",
      "showPriorSessionLevels",
      "nakedPocExtension",
      "showMidpoint",
      "fillValueArea",
      "highlightStartEnd",
      "showDayType",
    ] as const) {
      if (typeof saved[key] === "boolean") settings[key] = saved[key];
    }
    if ([30, 60, 120, 240].includes(saved.blockMinutes)) settings.blockMinutes = saved.blockMinutes;
    if ([30, 60, 90, 120].includes(saved.ibMinutes)) settings.ibMinutes = saved.ibMinutes;
    if (Number.isInteger(saved.valueArea) && saved.valueArea >= 1 && saved.valueArea <= 100) {
      settings.valueArea = saved.valueArea;
    }
  } catch {
    // Settings remain usable when storage is unavailable.
  }
  return settings;
}

export function loadTpoMerges(symbol: string): number[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(`avalon.tpo.merges.${symbol}`) ?? "[]");
    if (Array.isArray(saved)) return saved.filter((day): day is number => Number.isSafeInteger(day));
  } catch {
    // Settings remain usable when storage is unavailable.
  }
  return [];
}

export function saveTpoPreference(key: string, value: TpoSettings | number[]): void {
  try {
    localStorage.setItem(`avalon.tpo.${key}`, JSON.stringify(value));
  } catch {
    // The current chart still uses the updated setting.
  }
}
