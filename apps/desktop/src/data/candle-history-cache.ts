export interface CachedCandleBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface CachedSeriesRecord {
  key: string;
  updatedAtMs: number;
  bars: CachedCandleBar[];
}

const DB_NAME = "allegedly-candle-history-v1";
const STORE_NAME = "series";
const DB_VERSION = 2;
export const MAX_CACHED_BARS_PER_SERIES = 10_000;
export const MAX_CACHED_SERIES_KEYS = 40;

let dbPromise: Promise<IDBDatabase | null> | null = null;

export function makeCandleCacheKey(
  source: string,
  symbol: string,
  timeframe: string,
): string {
  return `${source}:${symbol}:${timeframe}`;
}

/**
 * Merges cached historical bars with newly fetched bars. Fresh bars take
 * precedence on timestamp collisions; the output is strictly ascending by time
 * and capped to the newest `maxBars` entries.
 */
export function mergeCachedAndFreshBars(
  cached: readonly CachedCandleBar[],
  fresh: readonly CachedCandleBar[],
  maxBars = MAX_CACHED_BARS_PER_SERIES,
): CachedCandleBar[] {
  if (cached.length === 0 && fresh.length === 0) return [];
  const byTime = new Map<number, CachedCandleBar>();
  for (const bar of cached) {
    if (Number.isFinite(bar.time) && Number.isFinite(bar.close)) {
      byTime.set(bar.time, bar);
    }
  }
  for (const bar of fresh) {
    if (Number.isFinite(bar.time) && Number.isFinite(bar.close)) {
      byTime.set(bar.time, bar);
    }
  }
  const merged = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  if (merged.length > maxBars) {
    return merged.slice(merged.length - maxBars);
  }
  return merged;
}

function openHistoryDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (db.objectStoreNames.contains(STORE_NAME)) {
          db.deleteObjectStore(STORE_NAME);
        }
        db.createObjectStore(STORE_NAME, { keyPath: "key" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function readCachedCandleHistory(
  source: string,
  symbol: string,
  timeframe: string,
): Promise<CachedCandleBar[]> {
  const db = await openHistoryDb();
  if (!db) return [];
  const key = makeCandleCacheKey(source, symbol, timeframe);

  return new Promise<CachedCandleBar[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const rec = req.result as CachedSeriesRecord | undefined;
        resolve(Array.isArray(rec?.bars) ? rec.bars : []);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function writeCachedCandleHistory(
  source: string,
  symbol: string,
  timeframe: string,
  bars: readonly CachedCandleBar[],
): Promise<void> {
  if (bars.length === 0) return;
  const db = await openHistoryDb();
  if (!db) return;

  const key = makeCandleCacheKey(source, symbol, timeframe);
  const trimmed =
    bars.length > MAX_CACHED_BARS_PER_SERIES
      ? bars.slice(bars.length - MAX_CACHED_BARS_PER_SERIES)
      : [...bars];

  const record: CachedSeriesRecord = {
    key,
    updatedAtMs: Date.now(),
    bars: trimmed,
  };

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(record);

      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as CachedSeriesRecord[]) ?? [];
        if (all.length > MAX_CACHED_SERIES_KEYS) {
          all.sort((a, b) => a.updatedAtMs - b.updatedAtMs);
          const toDelete = all.length - MAX_CACHED_SERIES_KEYS;
          for (let i = 0; i < toDelete; i++) {
            if (all[i].key !== key) {
              store.delete(all[i].key);
            }
          }
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
