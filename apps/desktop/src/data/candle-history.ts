export const HISTORY_SCROLL_TRIGGER_BARS = 50;
export const HISTORY_LOOKAHEAD_MIN_BARS = 150;
export const HISTORY_LOOKAHEAD_MAX_BARS = 1_500;

export interface LogicalRangeLike {
  from: number;
  to: number;
}

/**
 * Computes a zoom-aware prefetch buffer so older candles start loading well
 * before the user ever reaches blank space — even when zoomed far out.
 */
export function computeHistoryTriggerThreshold(
  logicalRange: LogicalRangeLike | null,
  minBars = HISTORY_LOOKAHEAD_MIN_BARS,
  maxBars = HISTORY_LOOKAHEAD_MAX_BARS,
): number {
  if (!logicalRange || !Number.isFinite(logicalRange.from) || !Number.isFinite(logicalRange.to)) {
    return minBars;
  }
  const visibleBars = Math.max(0, logicalRange.to - logicalRange.from);
  return Math.min(maxBars, Math.max(minBars, Math.round(visibleBars * 1.25)));
}

export interface ShouldFetchOlderHistoryInput {
  logicalRange: LogicalRangeLike | null;
  loading: boolean;
  exhausted: boolean;
  activeBarCount: number;
  maxBars: number;
  triggerThreshold?: number;
}

/**
 * Determines whether the chart viewport is close enough to the left edge of
 * loaded bars to trigger a lazy historical page fetch.
 */
export function shouldFetchOlderHistory(input: ShouldFetchOlderHistoryInput): boolean {
  const {
    logicalRange,
    loading,
    exhausted,
    activeBarCount,
    maxBars,
    triggerThreshold = HISTORY_SCROLL_TRIGGER_BARS,
  } = input;
  if (!logicalRange || loading || exhausted) return false;
  if (!Number.isFinite(logicalRange.from) || logicalRange.from >= triggerThreshold) return false;
  if (activeBarCount <= 0 || activeBarCount >= maxBars) return false;
  return true;
}

export interface PrependOlderHistoryInput<TBar extends { time: number }, TVol> {
  existingCandles: readonly TBar[];
  existingVolumes: readonly TVol[];
  existingBuyVolumes: readonly number[];
  existingSellVolumes: readonly number[];
  incomingCandles: readonly TBar[];
  incomingVolumes: readonly TVol[];
  incomingBuyVolumes: readonly number[];
  incomingSellVolumes: readonly number[];
  maxBars?: number;
}

export interface PrependOlderHistoryResult<TBar extends { time: number }, TVol> {
  addedCount: number;
  candles: TBar[];
  volumes: TVol[];
  buyVolumes: number[];
  sellVolumes: number[];
  keptTimes: number[];
  exhausted: boolean;
}

/**
 * Prepends older historical bars strictly before the oldest existing bar,
 * deduplicated and sorted in ascending timestamp order, without disturbing
 * the trailing active/live forming candle.
 */
export function prependOlderHistoryBars<TBar extends { time: number }, TVol>(
  input: PrependOlderHistoryInput<TBar, TVol>,
): PrependOlderHistoryResult<TBar, TVol> {
  const {
    existingCandles,
    existingVolumes,
    existingBuyVolumes,
    existingSellVolumes,
    incomingCandles,
    incomingVolumes,
    incomingBuyVolumes,
    incomingSellVolumes,
    maxBars = Number.POSITIVE_INFINITY,
  } = input;

  const firstExistingTime =
    existingCandles.length > 0 ? Number(existingCandles[0].time) : Number.POSITIVE_INFINITY;
  const remaining = Math.max(0, maxBars - existingCandles.length);

  if (remaining <= 0 || incomingCandles.length === 0) {
    return {
      addedCount: 0,
      candles: [...existingCandles],
      volumes: [...existingVolumes],
      buyVolumes: [...existingBuyVolumes],
      sellVolumes: [...existingSellVolumes],
      keptTimes: [],
      exhausted: incomingCandles.length === 0,
    };
  }

  // Collect strictly older bars, sort ascending, and deduplicate by timestamp.
  const candidates: Array<{
    time: number;
    candle: TBar;
    volume: TVol;
    buy: number;
    sell: number;
  }> = [];

  for (let i = 0; i < incomingCandles.length; i++) {
    const t = Number(incomingCandles[i].time);
    if (!Number.isFinite(t) || t <= 0 || t >= firstExistingTime) continue;
    candidates.push({
      time: t,
      candle: incomingCandles[i],
      volume: incomingVolumes[i],
      buy: incomingBuyVolumes[i] ?? 0,
      sell: incomingSellVolumes[i] ?? 0,
    });
  }

  candidates.sort((a, b) => a.time - b.time);

  const deduped: typeof candidates = [];
  for (const item of candidates) {
    if (deduped.length > 0 && deduped[deduped.length - 1].time === item.time) {
      deduped[deduped.length - 1] = item;
    } else {
      deduped.push(item);
    }
  }

  // Keep the most recent older bars if remaining capacity is smaller than the page.
  const kept = deduped.length > remaining ? deduped.slice(deduped.length - remaining) : deduped;
  if (kept.length === 0) {
    return {
      addedCount: 0,
      candles: [...existingCandles],
      volumes: [...existingVolumes],
      buyVolumes: [...existingBuyVolumes],
      sellVolumes: [...existingSellVolumes],
      keptTimes: [],
      exhausted: true,
    };
  }

  return {
    addedCount: kept.length,
    candles: [...kept.map((k) => k.candle), ...existingCandles],
    volumes: [...kept.map((k) => k.volume), ...existingVolumes],
    buyVolumes: [...kept.map((k) => k.buy), ...existingBuyVolumes],
    sellVolumes: [...kept.map((k) => k.sell), ...existingSellVolumes],
    keptTimes: kept.map((k) => k.time),
    exhausted: false,
  };
}

/**
 * Shifts the chart's visible logical range right by `prependedCount` so the
 * user's visible timestamps remain pinned in place with zero scroll jump.
 */
export function shiftVisibleLogicalRange(
  prevRange: LogicalRangeLike | null,
  prependedCount: number,
): LogicalRangeLike | null {
  if (!prevRange || prependedCount <= 0) return prevRange;
  return {
    from: prevRange.from + prependedCount,
    to: prevRange.to + prependedCount,
  };
}
