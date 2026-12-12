/**
 * Free Public Deribit Options Chain fetcher & GEX / Expected Move / Dashboard analytics.
 *
 * Uses Deribit's public `get_book_summary_by_currency` endpoint (zero API keys required)
 * to compute:
 * - Strike-by-strike Net GEX ($ per 1% move) via Black-Scholes Gamma
 * - Call Wall, Put Wall, Gamma Flip, Max Pain, and Top ★ strike
 * - Expected Move per expiry (`0.85 * ATM straddle` + 1σ move)
 * - Options Dashboard KPIs (Net GEX, ATM IV, Put/Call OI, Front Expected Move)
 */

export interface DeribitBookSummaryRaw {
  instrument_name: string;
  open_interest: number;
  mark_iv: number;
  underlying_price: number;
  mark_price: number;
  volume?: number;
}

export interface GexStrikeRow {
  strike: number;
  netGexUsd: number;
  absGexUsd: number;
  callOi: number;
  putOi: number;
}

export interface ExpectedMoveBar {
  expiryLabel: string;
  expiryMs: number;
  daysToExpiry: number;
  atmIvPct: number;
  expectedMovePct: number;
  expectedMoveUsd: number;
  oneSigmaUsd: number;
  forwardPrice: number;
}

export interface DeribitOptionsSnapshot {
  currency: "BTC" | "ETH";
  fetchedAtMs: number;
  spotPrice: number;
  netGexUsd: number;
  callWall: number | null;
  putWall: number | null;
  gammaFlip: number | null;
  maxPain: number | null;
  topStrike: number | null;
  totalCallOi: number;
  totalPutOi: number;
  putCallRatio: number;
  frontAtmIvPct: number | null;
  frontExpectedMovePct: number | null;
  frontExpectedMoveUsd: number | null;
  strikes: GexStrikeRow[];
  expectedMoves: ExpectedMoveBar[];
}

const MONTH_MAP: Record<string, number> = {
  JAN: 0,
  FEB: 1,
  MAR: 2,
  APR: 3,
  MAY: 4,
  JUN: 5,
  JUL: 6,
  AUG: 7,
  SEP: 8,
  OCT: 9,
  NOV: 10,
  DEC: 11,
};

function parseDeribitInstrument(name: string): {
  currency: string;
  expiryLabel: string;
  expiryMs: number;
  strike: number;
  type: "C" | "P";
} | null {
  // Format: BTC-28MAR26-90000-C
  const parts = name.split("-");
  if (parts.length !== 4) return null;
  const [currency, expStr, strikeStr, cp] = parts;
  if (cp !== "C" && cp !== "P") return null;
  const strike = Number(strikeStr);
  if (!Number.isFinite(strike) || strike <= 0) return null;
  const m = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(expStr);
  if (!m) return null;
  const day = Number(m[1]);
  const month = MONTH_MAP[m[2]];
  const year = 2000 + Number(m[3]);
  if (month === undefined || !Number.isFinite(day)) return null;
  // Deribit options settle at 08:00 UTC
  const expiryMs = Date.UTC(year, month, day, 8, 0, 0);
  return { currency, expiryLabel: expStr, expiryMs, strike, type: cp };
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Abramowitz & Stegun 7.1.26 fast normal CDF approximation (max error < 7.5e-8). */
function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * ax);
  const erf =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return 0.5 * (1 + sign * erf);
}

function bsGamma(spot: number, strike: number, tYears: number, iv: number): number {
  if (spot <= 0 || strike <= 0 || tYears <= 0 || iv <= 0) return 0;
  const sqrtT = Math.sqrt(tYears);
  const d1 = (Math.log(spot / strike) + 0.5 * iv * iv * tYears) / (iv * sqrtT);
  return normPdf(d1) / (spot * iv * sqrtT);
}

export function resolveDeribitCurrency(symbol: string): "BTC" | "ETH" | null {
  const up = symbol.toUpperCase();
  if (up.startsWith("BTC") || up.includes("BTC/") || up.includes("BTC-")) return "BTC";
  if (up.startsWith("ETH") || up.includes("ETH/") || up.includes("ETH-")) return "ETH";
  return null;
}

export function computeDeribitOptionsSnapshot(
  currency: "BTC" | "ETH",
  rawRows: readonly DeribitBookSummaryRaw[],
  nowMs: number = Date.now(),
): DeribitOptionsSnapshot | null {
  const parsed: {
    expiryLabel: string;
    expiryMs: number;
    tYears: number;
    strike: number;
    type: "C" | "P";
    oi: number;
    iv: number;
    underlying: number;
  }[] = [];

  const underlyings: number[] = [];
  for (const row of rawRows) {
    if (!row || typeof row.instrument_name !== "string") continue;
    const p = parseDeribitInstrument(row.instrument_name);
    if (!p) continue;
    const tMs = p.expiryMs - nowMs;
    if (tMs <= 60_000) continue; // expired
    const oi = Number(row.open_interest) || 0;
    const ivPct = Number(row.mark_iv) || 0;
    const underlying = Number(row.underlying_price) || 0;
    if (underlying > 0) underlyings.push(underlying);
    parsed.push({
      expiryLabel: p.expiryLabel,
      expiryMs: p.expiryMs,
      tYears: tMs / (365 * 86_400_000),
      strike: p.strike,
      type: p.type,
      oi,
      iv: ivPct / 100,
      underlying,
    });
  }

  if (parsed.length === 0 || underlyings.length === 0) return null;
  underlyings.sort((a, b) => a - b);
  const spotPrice = underlyings[Math.floor(underlyings.length / 2)];

  const strikeMap = new Map<number, GexStrikeRow>();
  let totalCallOi = 0;
  let totalPutOi = 0;
  let netGexUsd = 0;

  const byExpiry = new Map<
    number,
    { label: string; tYears: number; forward: number; bestDist: number; atmIv: number }
  >();

  for (const c of parsed) {
    const s = c.underlying > 0 ? c.underlying : spotPrice;
    const gamma = c.iv > 0 ? bsGamma(s, c.strike, c.tYears, c.iv) : 0;
    // GEX in USD per 1% move (Open Interest basis: calls +, puts -)
    const gexMag = gamma * c.oi * s * s * 0.01;
    const signedGex = c.type === "C" ? gexMag : -gexMag;
    netGexUsd += signedGex;

    if (c.type === "C") totalCallOi += c.oi;
    else totalPutOi += c.oi;

    let row = strikeMap.get(c.strike);
    if (!row) {
      row = { strike: c.strike, netGexUsd: 0, absGexUsd: 0, callOi: 0, putOi: 0 };
      strikeMap.set(c.strike, row);
    }
    row.netGexUsd += signedGex;
    row.absGexUsd += gexMag;
    if (c.type === "C") row.callOi += c.oi;
    else row.putOi += c.oi;

    // Track ATM IV per expiry
    if (c.iv > 0) {
      const dist = Math.abs(c.strike - s);
      const ex = byExpiry.get(c.expiryMs);
      if (!ex || dist < ex.bestDist) {
        byExpiry.set(c.expiryMs, {
          label: c.expiryLabel,
          tYears: c.tYears,
          forward: s,
          bestDist: dist,
          atmIv: c.iv,
        });
      }
    }
  }

  const strikes = [...strikeMap.values()].sort((a, b) => a.strike - b.strike);

  // Call Wall (>= spot, max positive netGex), Put Wall (<= spot, most negative netGex), Top ★
  let callWall: number | null = null;
  let maxCallGex = 0;
  let putWall: number | null = null;
  let minPutGex = 0;
  let topStrike: number | null = null;
  let maxAbsGex = 0;

  for (const row of strikes) {
    if (row.strike >= spotPrice && row.netGexUsd > maxCallGex) {
      maxCallGex = row.netGexUsd;
      callWall = row.strike;
    }
    if (row.strike <= spotPrice && row.netGexUsd < minPutGex) {
      minPutGex = row.netGexUsd;
      putWall = row.strike;
    }
    if (Math.abs(row.netGexUsd) > maxAbsGex) {
      maxAbsGex = Math.abs(row.netGexUsd);
      topStrike = row.strike;
    }
  }

  // Gamma Flip: zero-crossing of cumulative/strike net GEX nearest spot
  let gammaFlip: number | null = null;
  let bestFlipDist = Infinity;
  for (let i = 1; i < strikes.length; i++) {
    const a = strikes[i - 1];
    const b = strikes[i];
    if ((a.netGexUsd <= 0 && b.netGexUsd >= 0) || (a.netGexUsd >= 0 && b.netGexUsd <= 0)) {
      const denom = b.netGexUsd - a.netGexUsd;
      const frac = Math.abs(denom) > 1e-9 ? -a.netGexUsd / denom : 0.5;
      const cross = a.strike + (b.strike - a.strike) * Math.max(0, Math.min(1, frac));
      const d = Math.abs(cross - spotPrice);
      if (d < bestFlipDist && d <= spotPrice * 0.5) {
        bestFlipDist = d;
        gammaFlip = cross;
      }
    }
  }

  // Max Pain: strike minimizing total option expiry payout across active strikes near spot
  let maxPain: number | null = null;
  let minPayout = Infinity;
  const candidateStrikes = strikes.filter(
    (s) => s.strike >= spotPrice * 0.5 && s.strike <= spotPrice * 1.5,
  );
  for (const cand of candidateStrikes) {
    let payout = 0;
    for (const s of strikes) {
      if (cand.strike > s.strike) payout += (cand.strike - s.strike) * s.callOi;
      if (cand.strike < s.strike) payout += (s.strike - cand.strike) * s.putOi;
    }
    if (payout < minPayout) {
      minPayout = payout;
      maxPain = cand.strike;
    }
  }

  // Expected Move per expiry: 0.85 * 2 * F * (2*N(sigma*sqrt(T)/2) - 1)
  const expectedMoves: ExpectedMoveBar[] = [...byExpiry.entries()]
    .sort((a, b) => a[0] - b[0])
    .slice(0, 12)
    .map(([expiryMs, info]) => {
      const sqrtT = Math.sqrt(info.tYears);
      const straddleFrac = 2 * (2 * normCdf((info.atmIv * sqrtT) / 2) - 1);
      const emFrac = 0.85 * straddleFrac;
      const oneSigmaUsd = info.forward * info.atmIv * sqrtT;
      return {
        expiryLabel: info.label,
        expiryMs,
        daysToExpiry: Math.max(0.1, info.tYears * 365),
        atmIvPct: info.atmIv * 100,
        expectedMovePct: emFrac * 100,
        expectedMoveUsd: info.forward * emFrac,
        oneSigmaUsd,
        forwardPrice: info.forward,
      };
    });

  const front = expectedMoves[0] ?? null;

  return {
    currency,
    fetchedAtMs: nowMs,
    spotPrice,
    netGexUsd,
    callWall,
    putWall,
    gammaFlip,
    maxPain,
    topStrike,
    totalCallOi,
    totalPutOi,
    putCallRatio: totalCallOi > 0 ? totalPutOi / totalCallOi : 0,
    frontAtmIvPct: front ? front.atmIvPct : null,
    frontExpectedMovePct: front ? front.expectedMovePct : null,
    frontExpectedMoveUsd: front ? front.expectedMoveUsd : null,
    strikes,
    expectedMoves,
  };
}

const CACHE_TTL_MS = 60_000;
const snapshotCache = new Map<"BTC" | "ETH", DeribitOptionsSnapshot>();

export async function fetchDeribitOptionsSnapshot(
  currency: "BTC" | "ETH",
  signal?: AbortSignal,
): Promise<DeribitOptionsSnapshot | null> {
  const cached = snapshotCache.get(currency);
  if (cached && Date.now() - cached.fetchedAtMs < CACHE_TTL_MS) {
    return cached;
  }
  try {
    const url = `https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=${currency}&kind=option`;
    const resp = await fetch(url, { signal });
    if (!resp.ok) return cached ?? null;
    const json = (await resp.json()) as { result?: DeribitBookSummaryRaw[] };
    if (!Array.isArray(json.result)) return cached ?? null;
    const snap = computeDeribitOptionsSnapshot(currency, json.result);
    if (snap) snapshotCache.set(currency, snap);
    return snap ?? cached ?? null;
  } catch {
    return cached ?? null;
  }
}
