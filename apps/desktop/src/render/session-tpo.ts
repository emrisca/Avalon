import { colorWithOpacity, parseColorWithOpacity } from "@avalon/ui-chrome";
import { DEFAULT_TPO_SETTINGS, type TpoSettings } from "./tpo-settings";
import type { TpoRow128 } from "@avalon/ipc-client";

/**
 * Derives a chronological period-gradient shade directly from the user's chosen base color.
 * Early periods are slightly deeper/muted; later periods brighten toward a crisp tint of the same hue.
 */
export function computeTpoPeriodColor(
  baseColor: string,
  periodIndex: number,
  totalPeriods: number,
  gradientEnabled: boolean,
): string {
  if (!gradientEnabled || totalPeriods <= 1) {
    return colorWithOpacity(baseColor, 1);
  }
  const parsed = parseColorWithOpacity(baseColor);
  if (!parsed) return colorWithOpacity(baseColor, 1);
  const hex = parsed.hex6.replace("#", "");
  if (hex.length !== 6) return colorWithOpacity(baseColor, 1);
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  const t = Math.max(0, Math.min(1, periodIndex / (totalPeriods - 1)));
  // Shift from -22% darker at session start (t=0) through base at ~0.35 to +42% brighter at session end (t=1).
  let nr: number;
  let ng: number;
  let nb: number;
  if (t < 0.35) {
    const k = (0.35 - t) / 0.35; // 1 -> 0
    const factor = 1 - k * 0.24;
    nr = Math.round(r * factor);
    ng = Math.round(g * factor);
    nb = Math.round(b * factor);
  } else {
    const k = (t - 0.35) / 0.65; // 0 -> 1
    const lift = k * 0.48;
    nr = Math.round(r + (255 - r) * lift);
    ng = Math.round(g + (255 - g) * lift);
    nb = Math.round(b + (255 - b) * lift);
  }
  const alpha = Math.max(0, Math.min(1, parsed.opacity));
  return `rgba(${nr}, ${ng}, ${nb}, ${alpha.toFixed(3)})`;
}

const SESSION_SECONDS = 86_400;
const PERIOD_SECONDS = 1_800;
const MAX_ROWS = 40;

interface Session {
  firstTime: number;
  ranges: Map<number, { low: number; high: number }>;
  revision: number;
  cached?: { key: string; profile: TpoProfile };
}

export interface TpoProfile {
  time: number;
  endTime: number;
  days: readonly number[];
  rows: TpoRow128[];
  rowTicks: number;
  maxStack: number;
  maxPeriod: number;
  poc: bigint;
  vah: bigint;
  val: bigint;
  /** Session high & low ticks */
  highTick: bigint;
  lowTick: bigint;
  /** Initial Balance (first 60m by default) low & high ticks */
  ibLowTick: bigint;
  ibHighTick: bigint;
  /** True when >= 2 periods printed at the exact top/bottom row (unfinished auction / poor extreme) */
  poorHigh: boolean;
  poorLow: boolean;
  /** Interior rows with exactly 1 TPO letter (fast traverse / single prints) */
  singlePrintTicks: Set<bigint>;
  /** First & last active period indices in this profile */
  firstPeriod: number;
  lastPeriod: number;
  /** Classified Market Profile day type */
  dayType: "Normal" | "Trend" | "Neutral" | "Double Dist";
}

export function unmergeTpoDays(merges: readonly number[], profileDays: readonly number[]): number[] {
  if (profileDays.length <= 1) return [...merges];
  const toRemove = new Set(profileDays.slice(1));
  return merges.filter((day) => !toRemove.has(day));
}

export class SessionTpo {
  private readonly sessions = new Map<number, Session>();

  constructor(private readonly tickSize: number) {}

  clear(): void {
    this.sessions.clear();
  }

  add(time: number, low: number, high: number): void {
    if (![time, low, high].every(Number.isFinite) || low > high) return;
    const day = Math.floor(time / SESSION_SECONDS) * SESSION_SECONDS;
    let session = this.sessions.get(day);
    if (!session) {
      session = { firstTime: time, ranges: new Map(), revision: 0 };
      this.sessions.set(day, session);
    }
    const period = Math.floor((time - day) / PERIOD_SECONDS);
    const prior = session.ranges.get(period);
    const range = { low: Math.min(low, prior?.low ?? low), high: Math.max(high, prior?.high ?? high) };
    if (prior?.low === range.low && prior.high === range.high && time >= session.firstTime) return;
    session.firstTime = Math.min(time, session.firstTime);
    session.ranges.set(period, range);
    session.revision++;
  }

  days(): number[] {
    return [...this.sessions.keys()].sort((a, b) => a - b);
  }

  *visible(from: number, to: number, merges: readonly number[] = [], valueArea = 70, blockMinutes = 30): IterableIterator<TpoProfile> {
    if (this.tickSize <= 0) return;
    const groups: number[][] = [];
    const mergedDays = new Set(merges);
    for (const day of this.days()) {
      const previous = groups.at(-1);
      if (previous && mergedDays.has(day)) previous.push(day);
      else groups.push([day]);
    }
    for (const group of groups) {
      const endTime = group[group.length - 1] + SESSION_SECONDS;
      const sessions = group.map((day) => this.sessions.get(day)!);
      const first = sessions[0];
      if (endTime <= from || first.firstTime > to) continue;
      const key = JSON.stringify([valueArea, blockMinutes, group, sessions.map((session) => session.revision)]);
      if (first.cached?.key !== key) {
        first.cached = { key, profile: this.buildProfile(sessions, group, endTime, valueArea, blockMinutes) };
      }
      yield first.cached.profile;
    }
  }

  private buildProfile(sessions: Session[], days: readonly number[], endTime: number, valueArea: number, blockMinutes: number): TpoProfile {
    const tickSize = this.tickSize;
    const buckets = new Map<number, { period: number; low: number; high: number }>();
    for (const [index, session] of sessions.entries()) {
      for (const [halfHour, range] of session.ranges) {
        const period = Math.floor((halfHour + index * 48) * 30 / blockMinutes);
        const prior = buckets.get(period);
        buckets.set(period, {
          period,
          low: Math.min(range.low, prior?.low ?? range.low),
          high: Math.max(range.high, prior?.high ?? range.high),
        });
      }
    }
    const ranges = [...buckets.values()];
    const lowTick = Math.floor(Math.min(...ranges.map((range) => range.low)) / tickSize);
    const highTick = Math.floor(Math.max(...ranges.map((range) => range.high)) / tickSize);
    const rowTicks = Math.max(1, Math.ceil((highTick - lowTick + 1) / MAX_ROWS));
    const masks = new Map<number, bigint>();
    for (const range of ranges) {
      const low = Math.floor((Math.floor(range.low / tickSize) - lowTick) / rowTicks);
      const high = Math.floor((Math.floor(range.high / tickSize) - lowTick) / rowTicks);
      for (let row = low; row <= high; row++) {
        masks.set(row, (masks.get(row) ?? 0n) | (1n << BigInt(range.period)));
      }
    }
    const rows = Array.from({ length: Math.ceil((highTick - lowTick + 1) / rowTicks) }, (_, row) => ({
      priceTick: BigInt(lowTick + row * rowTicks),
      periodMask: masks.get(row) ?? 0n,
    }));
    const counts = rows.map(({ periodMask }) => {
      let count = 0;
      for (let bits = periodMask; bits; bits &= bits - 1n) count++;
      return count;
    });
    const mid = (rows.length - 1) / 2;
    const poc = counts.reduce((best, count, index) =>
      count > counts[best] || (count === counts[best] && Math.abs(index - mid) < Math.abs(best - mid))
        ? index : best, 0);
    const target = Math.ceil(counts.reduce((sum, count) => sum + count, 0) * valueArea / 100);
    let low = poc;
    let high = poc;
    let included = counts[poc];
    while (included < target && (low > 0 || high < counts.length - 1)) {
      const below = counts[low - 1] ?? -1;
      const above = counts[high + 1] ?? -1;
      if (above >= below) included += counts[++high];
      else included += counts[--low];
    }
    const maxPeriod = ranges.reduce((max, range) => Math.max(max, range.period), 0);
    const firstPeriod = ranges.reduce((min, range) => Math.min(min, range.period), maxPeriod);
    const lastPeriod = maxPeriod;

    // Initial Balance: periods covering the first 60 minutes (default 2 × 30m periods)
    const ibPeriodCount = Math.max(1, Math.round(60 / blockMinutes));
    const ibRanges = ranges.filter((r) => r.period < firstPeriod + ibPeriodCount);
    const ibSrc = ibRanges.length > 0 ? ibRanges : ranges;
    const ibLowTick = BigInt(Math.floor(Math.min(...ibSrc.map((r) => r.low)) / tickSize));
    const ibHighTick = BigInt(Math.floor(Math.max(...ibSrc.map((r) => r.high)) / tickSize));

    const profLowTick = rows[0].priceTick;
    const profHighTick = rows[rows.length - 1].priceTick;
    const poorLow = rows.length >= 2 && counts[0] >= 2;
    const poorHigh = rows.length >= 2 && counts[rows.length - 1] >= 2;

    // Interior single prints (rows strictly between top/bottom tails with count === 1)
    const singlePrintTicks = new Set<bigint>();
    let firstMulti = 0;
    while (firstMulti < counts.length && counts[firstMulti] <= 1) firstMulti++;
    let lastMulti = counts.length - 1;
    while (lastMulti >= 0 && counts[lastMulti] <= 1) lastMulti--;
    for (let idx = firstMulti + 1; idx < lastMulti; idx++) {
      if (counts[idx] === 1) singlePrintTicks.add(rows[idx].priceTick);
    }

    // Market Profile day type heuristic (based on range extension vs IB)
    const ibSpan = Math.max(1, Number(ibHighTick - ibLowTick));
    const totalSpan = Math.max(1, Number(profHighTick - profLowTick));
    const extAbove = Number(profHighTick - ibHighTick);
    const extBelow = Number(ibLowTick - profLowTick);
    const dayType: TpoProfile["dayType"] =
      singlePrintTicks.size >= 2 && totalSpan > ibSpan * 1.5
        ? "Double Dist"
        : totalSpan >= ibSpan * 1.9 && (extAbove <= 0 || extBelow <= 0)
          ? "Trend"
          : extAbove > ibSpan * 0.25 && extBelow > ibSpan * 0.25
            ? "Neutral"
            : "Normal";

    return {
      time: sessions[0].firstTime,
      endTime,
      days,
      rows,
      rowTicks,
      maxStack: counts[poc],
      maxPeriod,
      poc: rows[poc].priceTick,
      vah: rows[high].priceTick,
      val: rows[low].priceTick,
      highTick: profHighTick,
      lowTick: profLowTick,
      ibLowTick,
      ibHighTick,
      poorHigh,
      poorLow,
      singlePrintTicks,
      firstPeriod,
      lastPeriod,
      dayType,
    };
  }
}

interface TpoCoordinates {
  timeToX(time: number): number | null;
  priceToY(price: number): number | null;
}

function profileLayout(profile: TpoProfile, bridge: TpoCoordinates, width: number) {
  const x = bridge.timeToX(profile.time);
  const endX = bridge.timeToX(profile.endTime);
  if (x === null || x >= width || endX === null || endX <= x || endX < 0) return null;
  const cellWidth = Math.min(11, (endX - x) / (profile.maxStack + 1));
  return cellWidth >= 0.35 ? { x, endX, cellWidth } : null;
}

export function hitTestTpoProfile(
  profiles: Iterable<TpoProfile>,
  bridge: TpoCoordinates,
  tickSize: number,
  width: number,
  px: number,
  py: number,
): TpoProfile | null {
  if (px < 0 || px >= width) return null;
  for (const profile of profiles) {
    const layout = profileLayout(profile, bridge, width);
    if (!layout || px < layout.x || px >= layout.x + layout.cellWidth * profile.maxStack) continue;
    for (const row of profile.rows) {
      if (row.periodMask === 0n) continue;
      const price = Number(row.priceTick) * tickSize;
      const y = bridge.priceToY(price);
      const top = bridge.priceToY(price + profile.rowTicks * tickSize);
      if (y === null || top === null || py < Math.min(y, top) || py > Math.max(y, top)) continue;
      let count = 0;
      for (let bits = row.periodMask; bits; bits &= bits - 1n) count++;
      if (px < layout.x + layout.cellWidth * count) return profile;
    }
  }
  return null;
}

export function drawSessionTpo(
  ctx: CanvasRenderingContext2D,
  profiles: Iterable<TpoProfile>,
  bridge: TpoCoordinates,
  tickSize: number,
  width: number,
  height: number,
  settings: TpoSettings = DEFAULT_TPO_SETTINGS,
): void {
  const profileList = [...profiles];
  if (profileList.length === 0) return;
  ctx.save();
  ctx.font = "9px system-ui";
  ctx.textBaseline = "middle";
  for (let pIdx = 0; pIdx < profileList.length; pIdx++) {
    const profile = profileList[pIdx];
    const layout = profileLayout(profile, bridge, width);
    if (!layout) continue;
    const { x, endX: nextX, cellWidth } = layout;
    const span = nextX - x;

    // Optional Value Area shading behind the profile
    if (settings.fillValueArea) {
      const yVah = bridge.priceToY((Number(profile.vah) + profile.rowTicks) * tickSize);
      const yVal = bridge.priceToY(Number(profile.val) * tickSize);
      if (yVah !== null && yVal !== null) {
        const vaTop = Math.min(yVah, yVal);
        const vaH = Math.max(2, Math.abs(yVal - yVah));
        ctx.fillStyle = "rgba(59, 130, 246, 0.08)";
        ctx.fillRect(x, vaTop, Math.min(width - x, span), vaH);
      }
    }

    for (const row of profile.rows) {
      if (row.periodMask === 0n) continue;
      const price = Number(row.priceTick) * tickSize;
      const y = bridge.priceToY(price);
      const top = bridge.priceToY(price + profile.rowTicks * tickSize);
      if (y === null || top === null || Math.max(y, top) < 0 || Math.min(y, top) > height) continue;
      const rowTop = Math.min(y, top);
      const rowHeight = Math.abs(y - top);
      const gapX = settings.cellGrid && cellWidth >= 2.2 ? (cellWidth >= 5 ? 0.9 : 0.5) : 0;
      const gapY = settings.cellGrid && rowHeight >= 2.5 ? (rowHeight >= 5 ? 0.9 : 0.5) : 0.4;
      const drawW = Math.max(0.5, cellWidth - gapX);
      const drawH = Math.max(0.5, rowHeight - gapY);

      // Single-print interior row highlight
      if (settings.showSinglePrints && profile.singlePrintTicks.has(row.priceTick)) {
        ctx.fillStyle = "rgba(204, 0, 51, 0.14)";
        ctx.fillRect(x, rowTop, Math.min(width - x, Math.max(cellWidth * 3, span * 0.45)), drawH);
      }

      let left = x;
      for (let bits = row.periodMask, period = 0; bits; bits >>= 1n, period++) {
        if (!(bits & 1n)) continue;
        if (settings.highlightStartEnd && period === profile.firstPeriod) {
          ctx.fillStyle = "#3b82f6";
        } else if (settings.highlightStartEnd && period === profile.lastPeriod) {
          ctx.fillStyle = "#eb1d4e";
        } else if (row.priceTick === profile.poc) {
          ctx.fillStyle = colorWithOpacity(settings.pocColor, 1);
        } else {
          const base =
            row.priceTick >= profile.val && row.priceTick <= profile.vah
              ? settings.valueAreaColor
              : settings.outsideColor;
          ctx.fillStyle = computeTpoPeriodColor(base, period, profile.maxPeriod + 1, settings.periodGradient);
        }
        ctx.fillRect(left, rowTop, drawW, drawH);
        if (settings.letters && cellWidth >= 8 && rowHeight >= 7.5) {
          ctx.font = rowHeight >= 9 ? "9px system-ui" : "7px system-ui";
          ctx.fillStyle = colorWithOpacity(settings.letterColor, 1);
          ctx.textAlign = "center";
          ctx.fillText(String.fromCharCode(period % 52 < 26 ? 65 + period % 52 : 97 + period % 52 - 26),
            left + drawW / 2, rowTop + drawH / 2);
        }
        left += cellWidth;
      }
    }

    // Initial Balance Range (IBR) vertical bar on left edge + optional IB High/Low lines
    if (settings.showInitialBalance || settings.showIbLines) {
      const yIbHi = bridge.priceToY((Number(profile.ibHighTick) + profile.rowTicks) * tickSize);
      const yIbLo = bridge.priceToY(Number(profile.ibLowTick) * tickSize);
      if (yIbHi !== null && yIbLo !== null) {
        const ibTop = Math.min(yIbHi, yIbLo);
        const ibH = Math.max(2, Math.abs(yIbLo - yIbHi));
        if (settings.showInitialBalance) {
          ctx.fillStyle = "rgba(241, 245, 249, 0.72)";
          ctx.fillRect(Math.max(0, x - 3), ibTop, 2, ibH);
        }
        if (settings.showIbLines) {
          ctx.strokeStyle = "rgba(241, 245, 249, 0.45)";
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(x, ibTop + 0.5);
          ctx.lineTo(Math.min(width, nextX), ibTop + 0.5);
          ctx.moveTo(x, ibTop + ibH - 0.5);
          ctx.lineTo(Math.min(width, nextX), ibTop + ibH - 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
          if (span >= 75) {
            ctx.fillStyle = "rgba(241, 245, 249, 0.72)";
            ctx.font = "9px system-ui";
            ctx.textAlign = "left";
            ctx.fillText("IBH", Math.max(0, x + 3), Math.max(8, ibTop - 5));
            ctx.fillText("IBL", Math.max(0, x + 3), Math.min(height - 6, ibTop + ibH + 7));
          }
        }
      }
    }

    // Poor High & Poor Low markers (amber shelf lines)
    if (settings.showPoorExtremes) {
      ctx.strokeStyle = "rgba(255, 217, 102, 0.85)";
      ctx.setLineDash([4, 2]);
      if (profile.poorHigh) {
        const yPh = bridge.priceToY((Number(profile.highTick) + profile.rowTicks) * tickSize);
        if (yPh !== null && yPh >= 0 && yPh <= height) {
          ctx.beginPath();
          ctx.moveTo(x, yPh + 0.5);
          ctx.lineTo(Math.min(width, nextX), yPh + 0.5);
          ctx.stroke();
          if (span >= 60) {
            ctx.fillStyle = "#FFD966";
            ctx.font = "600 9px system-ui";
            ctx.textAlign = "left";
            ctx.fillText("Poor High", Math.max(0, x + 3), Math.max(8, yPh - 5));
          }
        }
      }
      if (profile.poorLow) {
        const yPl = bridge.priceToY(Number(profile.lowTick) * tickSize);
        if (yPl !== null && yPl >= 0 && yPl <= height) {
          ctx.beginPath();
          ctx.moveTo(x, yPl + 0.5);
          ctx.lineTo(Math.min(width, nextX), yPl + 0.5);
          ctx.stroke();
          if (span >= 60) {
            ctx.fillStyle = "#FFD966";
            ctx.font = "600 9px system-ui";
            ctx.textAlign = "left";
            ctx.fillText("Poor Low", Math.max(0, x + 3), Math.min(height - 6, yPl + 7));
          }
        }
      }
      ctx.setLineDash([]);
    }

    // Midpoint (half-back) line
    if (settings.showMidpoint) {
      const midPrice = ((Number(profile.highTick) + Number(profile.lowTick) + profile.rowTicks) / 2) * tickSize;
      const yMid = bridge.priceToY(midPrice);
      if (yMid !== null && yMid >= 0 && yMid <= height) {
        ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
        ctx.setLineDash([2, 4]);
        ctx.beginPath();
        ctx.moveTo(x, yMid + 0.5);
        ctx.lineTo(Math.min(width, nextX), yMid + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Prior-session levels (pPOC, pVAH, pVAL) carried onto this profile
    if (settings.showPriorSessionLevels && pIdx > 0) {
      const prev = profileList[pIdx - 1];
      const priorLevels: readonly [bigint, string, string][] = [
        [prev.poc, "pPOC", settings.pocLineColor],
        [prev.vah, "pVAH", settings.valueAreaLineColor],
        [prev.val, "pVAL", settings.valueAreaLineColor],
      ];
      ctx.setLineDash([2, 2]);
      for (const [tick, lbl, col] of priorLevels) {
        const y = bridge.priceToY((Number(tick) + prev.rowTicks / 2) * tickSize);
        if (y === null || y < 0 || y > height) continue;
        ctx.strokeStyle = colorWithOpacity(col, 0.55);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(Math.min(width, nextX), y);
        ctx.stroke();
        if (span >= 80) {
          ctx.fillStyle = colorWithOpacity(col, 0.8);
          ctx.font = "9px system-ui";
          ctx.textAlign = "right";
          ctx.fillText(lbl, Math.min(width - 4, nextX - 3), Math.max(8, y - 5));
        }
      }
      ctx.setLineDash([]);
    }

    const levels = new Map<bigint, string[]>();
    for (const [tick, label] of [[profile.poc, "POC"], [profile.vah, "VAH"], [profile.val, "VAL"]] as const) {
      if (label === "POC" ? !settings.pocLine : !settings.valueAreaLines) continue;
      const labels = levels.get(tick) ?? [];
      labels.push(label);
      levels.set(tick, labels);
    }
    for (const [tick, labels] of levels) {
      const y = bridge.priceToY((Number(tick) + profile.rowTicks / 2) * tickSize);
      if (y === null || y < 0 || y > height) continue;
      const isPoc = labels.includes("POC");
      ctx.strokeStyle = colorWithOpacity(isPoc ? settings.pocLineColor : settings.valueAreaLineColor, 1);
      ctx.setLineDash(isPoc ? [] : [3, 3]);
      let lineEndX = Math.min(width, nextX);
      // Naked POC extension: extend right until a later profile trades through it
      if (isPoc && settings.nakedPocExtension && pIdx < profileList.length - 1) {
        let tested = false;
        for (let f = pIdx + 1; f < profileList.length; f++) {
          const fut = profileList[f];
          if (fut.lowTick <= tick && fut.highTick >= tick) {
            const fx = bridge.timeToX(fut.time);
            if (fx !== null) lineEndX = Math.min(width, fx);
            tested = true;
            break;
          }
        }
        if (!tested) lineEndX = width;
      }
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(lineEndX, y);
      ctx.stroke();
      if (span >= 75) {
        ctx.fillStyle = isPoc ? "#f4aec2" : "#d5cee5";
        ctx.font = "9px system-ui";
        ctx.textAlign = "left";
        ctx.fillText(labels.join(" / "), Math.max(0, x + 3), Math.max(6, y - 6));
      }
    }

    // Optional Day Type label above profile
    if (settings.showDayType && span >= 55) {
      const yTop = bridge.priceToY((Number(profile.highTick) + profile.rowTicks) * tickSize);
      if (yTop !== null && yTop > 16) {
        ctx.fillStyle = "rgba(204, 204, 204, 0.82)";
        ctx.font = "600 9px system-ui";
        ctx.textAlign = "left";
        ctx.fillText(profile.dayType, Math.max(0, x + 2), Math.max(10, yTop - 12));
      }
    }
  }
  ctx.restore();
}
