import type { Logical, UTCTimestamp } from "lightweight-charts";

export interface TimeBarLike {
  time: number | UTCTimestamp;
}

export interface TimeScaleLike {
  timeToCoordinate(time: UTCTimestamp): number | null;
  logicalToCoordinate(logical: Logical): number | null;
  coordinateToTime(x: number): unknown;
  coordinateToLogical(x: number): number | null;
  options(): { barSpacing: number };
}

/**
 * Resolves the active timeframe bar step in seconds.
 * Prefers the explicit timeframe duration (immune to weekend/session gaps at the
 * right edge of `candles`), falling back to the smallest positive recent bar delta.
 */
export function resolveBarStepSec(
  candles: readonly TimeBarLike[],
  timeframeBarStepSec?: number,
): number {
  if (
    timeframeBarStepSec !== undefined &&
    Number.isFinite(timeframeBarStepSec) &&
    timeframeBarStepSec > 0
  ) {
    return timeframeBarStepSec;
  }

  const n = candles.length;
  if (n >= 2) {
    let minPositive = Infinity;
    const start = Math.max(1, n - 16);
    for (let i = start; i < n; i++) {
      const dt = Number(candles[i].time) - Number(candles[i - 1].time);
      if (Number.isFinite(dt) && dt > 0 && dt < minPositive) {
        minPositive = dt;
      }
    }
    if (Number.isFinite(minPositive) && minPositive > 0) {
      return minPositive;
    }
  }

  return 60;
}

function barIndexToCoordinate(
  scale: TimeScaleLike,
  candles: readonly TimeBarLike[],
  index: number,
): number | null {
  const bar = candles[index];
  if (bar !== undefined) {
    const byTime = scale.timeToCoordinate(bar.time as UTCTimestamp);
    if (byTime !== null && Number.isFinite(Number(byTime))) {
      return Number(byTime);
    }
  }
  const byLogical = scale.logicalToCoordinate(index as Logical);
  if (byLogical !== null && Number.isFinite(Number(byLogical))) {
    return Number(byLogical);
  }
  return null;
}

/**
 * Resolves the live horizontal pixels-per-bar spacing from Lightweight Charts.
 * Uses integer logical indices (0 and 1) so it never triggers LWC's `!isInteger`
 * guard, and always reflects interactive zoom/fitContent changes.
 */
export function resolveBarSpacing(
  scale: TimeScaleLike,
  candles: readonly TimeBarLike[],
): number | null {
  const c0 = scale.logicalToCoordinate(0 as Logical);
  const c1 = scale.logicalToCoordinate(1 as Logical);
  if (c0 !== null && c1 !== null) {
    const diff = Number(c1) - Number(c0);
    if (Number.isFinite(diff) && diff > 0) {
      return diff;
    }
  }

  const n = candles.length;
  if (n >= 2) {
    const xPrev = barIndexToCoordinate(scale, candles, n - 2);
    const xLast = barIndexToCoordinate(scale, candles, n - 1);
    if (xPrev !== null && xLast !== null) {
      const diff = xLast - xPrev;
      if (Number.isFinite(diff) && diff > 0) {
        return diff;
      }
    }
  }

  const optSpacing = scale.options().barSpacing;
  if (Number.isFinite(optSpacing) && optSpacing > 0) {
    return optSpacing;
  }

  return null;
}

/**
 * Converts a Unix timestamp (seconds) to a chart X pixel coordinate with full
 * TradingView-style sub-bar interpolation and left/right extrapolation.
 *
 * Unlike Lightweight Charts' `logicalToCoordinate(fractionalLogical)` — which
 * returns `0` for any non-integer logical index — this computes exact linear
 * interpolation between adjacent integer bar coordinates and smooth `barSpacing`
 * extrapolation past the first/last loaded bar.
 */
export function timeSecToCoordinate(
  scale: TimeScaleLike,
  candles: readonly TimeBarLike[],
  timeSec: number,
  timeframeBarStepSec: number,
): number | null {
  if (!Number.isFinite(timeSec)) return null;

  const direct = scale.timeToCoordinate(timeSec as UTCTimestamp);
  if (direct !== null && Number.isFinite(Number(direct))) {
    return Number(direct);
  }

  const n = candles.length;
  if (n === 0) return null;

  const lastIdx = n - 1;
  const firstTime = Number(candles[0].time);
  const lastTime = Number(candles[lastIdx].time);
  const step = resolveBarStepSec(candles, timeframeBarStepSec);

  if (timeSec === firstTime) {
    return barIndexToCoordinate(scale, candles, 0);
  }
  if (timeSec === lastTime) {
    return barIndexToCoordinate(scale, candles, lastIdx);
  }

  if (timeSec > lastTime) {
    const lastX = barIndexToCoordinate(scale, candles, lastIdx);
    const spacing = resolveBarSpacing(scale, candles);
    if (lastX === null || spacing === null) return null;
    return lastX + ((timeSec - lastTime) / step) * spacing;
  }

  if (timeSec < firstTime) {
    const firstX = barIndexToCoordinate(scale, candles, 0);
    const spacing = resolveBarSpacing(scale, candles);
    if (firstX === null || spacing === null) return null;
    return firstX + ((timeSec - firstTime) / step) * spacing;
  }

  // Binary search for bracketing bars: candles[lo].time <= timeSec <= candles[hi].time
  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (Number(candles[mid].time) <= timeSec) lo = mid;
    else hi = mid;
  }

  const t0 = Number(candles[lo].time);
  const t1 = Number(candles[hi].time);
  const x0 = barIndexToCoordinate(scale, candles, lo);
  if (timeSec === t0) return x0;
  const x1 = barIndexToCoordinate(scale, candles, hi);
  if (timeSec === t1) return x1;
  if (x0 === null || x1 === null) return null;

  const span = t1 - t0;
  if (span <= 0) return x0;
  const frac = (timeSec - t0) / span;
  return x0 + frac * (x1 - x0);
}

/**
 * Inverse of `timeSecToCoordinate`: converts any chart X pixel coordinate —
 * including sub-bar positions, future whitespace past the last bar, or historical
 * space before the first bar — into a Unix timestamp in seconds.
 */
export function coordinateToTimeSec(
  scale: TimeScaleLike,
  candles: readonly TimeBarLike[],
  x: number,
  timeframeBarStepSec: number,
  fallbackTimeSec: number,
): number {
  if (!Number.isFinite(x) || candles.length === 0) {
    return fallbackTimeSec;
  }

  const n = candles.length;
  const lastIdx = n - 1;
  const firstTime = Number(candles[0].time);
  const lastTime = Number(candles[lastIdx].time);
  const step = resolveBarStepSec(candles, timeframeBarStepSec);

  const firstX = barIndexToCoordinate(scale, candles, 0);
  const lastX = barIndexToCoordinate(scale, candles, lastIdx);
  const spacing = resolveBarSpacing(scale, candles);

  if (firstX === null || lastX === null || spacing === null) {
    const rawTime = scale.coordinateToTime(x);
    if (typeof rawTime === "number" && Number.isFinite(rawTime)) {
      return rawTime;
    }
    return fallbackTimeSec;
  }

  if (x >= lastX) {
    if (Math.abs(x - lastX) <= 1e-6) return lastTime;
    return Math.round(lastTime + ((x - lastX) / spacing) * step);
  }

  if (x <= firstX) {
    if (Math.abs(x - firstX) <= 1e-6) return firstTime;
    return Math.round(firstTime + ((x - firstX) / spacing) * step);
  }

  // Binary search for bracketing bars: x(lo) <= x <= x(hi)
  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    const midX = barIndexToCoordinate(scale, candles, mid);
    if (midX === null) break;
    if (midX <= x) lo = mid;
    else hi = mid;
  }

  const x0 = barIndexToCoordinate(scale, candles, lo);
  const x1 = barIndexToCoordinate(scale, candles, hi);
  if (x0 === null || x1 === null) {
    const rawTime = scale.coordinateToTime(x);
    if (typeof rawTime === "number" && Number.isFinite(rawTime)) {
      return rawTime;
    }
    return fallbackTimeSec;
  }

  const t0 = Number(candles[lo].time);
  const t1 = Number(candles[hi].time);
  if (Math.abs(x - x0) <= 1e-6 || x1 <= x0) return t0;
  if (Math.abs(x - x1) <= 1e-6) return t1;

  const frac = (x - x0) / (x1 - x0);
  return Math.round(t0 + frac * (t1 - t0));
}
