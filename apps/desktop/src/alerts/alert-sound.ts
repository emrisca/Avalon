/**
 * Offline Web Audio API alert sound synthesizer and sound preferences persistence.
 * Zero external audio assets required; works completely offline.
 */

export type AlertSoundPreset = "chime" | "bell" | "ping" | "alert_pulse" | "radar";

export interface AlertSoundSettings {
  enabled: boolean;
  preset: AlertSoundPreset;
  /** Volume from 0.0 to 1.0 */
  volume: number;
}

export const ALERT_SOUND_PRESET_LABELS: Record<AlertSoundPreset, string> = {
  chime: "Chime",
  bell: "Bell",
  ping: "Ping",
  alert_pulse: "Alert Pulse",
  radar: "Radar",
};

export const ALERT_SOUND_PRESETS: readonly AlertSoundPreset[] = [
  "chime",
  "bell",
  "ping",
  "alert_pulse",
  "radar",
];

export const DEFAULT_ALERT_SOUND_SETTINGS: AlertSoundSettings = {
  enabled: true,
  preset: "chime",
  volume: 0.7,
};

export const ALERT_SOUND_STORAGE_KEY = "allegedly.alert_sound_settings.v1";

function isValidPreset(value: unknown): value is AlertSoundPreset {
  return typeof value === "string" && (ALERT_SOUND_PRESETS as readonly string[]).includes(value);
}

export function clampAlertVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_ALERT_SOUND_SETTINGS.volume;
  return Math.max(0, Math.min(1, volume));
}

export function loadAlertSoundSettings(): AlertSoundSettings {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { ...DEFAULT_ALERT_SOUND_SETTINGS };
    }
    const raw = window.localStorage.getItem(ALERT_SOUND_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ALERT_SOUND_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AlertSoundSettings>;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_ALERT_SOUND_SETTINGS.enabled,
      preset: isValidPreset(parsed.preset) ? parsed.preset : DEFAULT_ALERT_SOUND_SETTINGS.preset,
      volume: typeof parsed.volume === "number" ? clampAlertVolume(parsed.volume) : DEFAULT_ALERT_SOUND_SETTINGS.volume,
    };
  } catch {
    return { ...DEFAULT_ALERT_SOUND_SETTINGS };
  }
}

export function saveAlertSoundSettings(settings: AlertSoundSettings): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const sanitized: AlertSoundSettings = {
      enabled: Boolean(settings.enabled),
      preset: isValidPreset(settings.preset) ? settings.preset : DEFAULT_ALERT_SOUND_SETTINGS.preset,
      volume: clampAlertVolume(settings.volume),
    };
    window.localStorage.setItem(ALERT_SOUND_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // ignore storage errors
  }
}

interface ToneSpec {
  type: OscillatorType;
  startOffsetSec: number;
  durationSec: number;
  freqStart: number;
  freqEnd?: number;
  gainScale?: number;
}

const PRESET_TONES: Record<AlertSoundPreset, readonly ToneSpec[]> = {
  chime: [
    { type: "sine", startOffsetSec: 0, durationSec: 0.26, freqStart: 880, freqEnd: 1174.66, gainScale: 1.0 },
    { type: "triangle", startOffsetSec: 0.12, durationSec: 0.34, freqStart: 1318.51, gainScale: 0.75 },
  ],
  bell: [
    { type: "sine", startOffsetSec: 0, durationSec: 0.55, freqStart: 1046.5, gainScale: 1.0 },
    { type: "sine", startOffsetSec: 0, durationSec: 0.42, freqStart: 2093.0, gainScale: 0.4 },
    { type: "triangle", startOffsetSec: 0.02, durationSec: 0.25, freqStart: 3135.96, gainScale: 0.2 },
  ],
  ping: [
    { type: "sine", startOffsetSec: 0, durationSec: 0.22, freqStart: 1567.98, freqEnd: 1396.91, gainScale: 1.0 },
  ],
  alert_pulse: [
    { type: "triangle", startOffsetSec: 0, durationSec: 0.13, freqStart: 783.99, gainScale: 0.9 },
    { type: "triangle", startOffsetSec: 0.16, durationSec: 0.13, freqStart: 1046.5, gainScale: 1.0 },
    { type: "triangle", startOffsetSec: 0.32, durationSec: 0.18, freqStart: 1318.51, gainScale: 1.0 },
  ],
  radar: [
    { type: "sine", startOffsetSec: 0, durationSec: 0.16, freqStart: 660, freqEnd: 1320, gainScale: 0.85 },
    { type: "sine", startOffsetSec: 0.22, durationSec: 0.22, freqStart: 880, freqEnd: 1760, gainScale: 0.95 },
  ],
};

export interface PlayAlertSoundOptions {
  /** Force play even when `settings.enabled` is false (e.g. preview button). */
  force?: boolean;
  /** Optional AudioContext constructor override for deterministic unit tests. */
  audioContextCtor?: typeof AudioContext;
}

/**
 * Play a synthesized Web Audio API alert sound immediately.
 * Returns true if audio scheduling succeeded, false if muted or unavailable.
 */
export function playAlertSound(
  settings: AlertSoundSettings = DEFAULT_ALERT_SOUND_SETTINGS,
  options?: PlayAlertSoundOptions,
): boolean {
  if (!options?.force && !settings.enabled) return false;
  const vol = clampAlertVolume(settings.volume);
  if (vol <= 0.001) return false;

  try {
    const AudioCtx =
      options?.audioContextCtor ??
      (typeof window !== "undefined"
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined);
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const preset = isValidPreset(settings.preset) ? settings.preset : "chime";
    const tones = PRESET_TONES[preset];
    // Cap peak gain to 0.24 so full 100% volume is crisp without clipping.
    const masterGain = vol * 0.24;
    let maxEnd = now;

    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = now + tone.startOffsetSec;
      const t1 = t0 + tone.durationSec;
      if (t1 > maxEnd) maxEnd = t1;

      osc.type = tone.type;
      osc.frequency.setValueAtTime(tone.freqStart, t0);
      if (tone.freqEnd && tone.freqEnd > 0) {
        osc.frequency.exponentialRampToValueAtTime(tone.freqEnd, t0 + tone.durationSec * 0.7);
      }

      const peak = Math.max(0.002, masterGain * (tone.gainScale ?? 1));
      gain.gain.setValueAtTime(0.0008, t0);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, t1);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t1 + 0.02);
    }

    const cleanupDelayMs = Math.max(150, Math.ceil((maxEnd - now + 0.15) * 1000));
    if (typeof window !== "undefined" && typeof ctx.close === "function") {
      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, cleanupDelayMs);
    }

    return true;
  } catch {
    return false;
  }
}
