export interface FredObservationDto {
  date: string;
  ts_ns: number;
  value_e9: number;
}

export interface FredSeriesDto {
  series_id: string;
  provenance: string;
  from_cache: boolean;
  observations: FredObservationDto[];
}

export interface EdgarFilingDto {
  form: string;
  filing_date: string;
  report_date: string;
  ts_ns: number;
  accession_number: string;
  primary_document: string;
  description: string;
}

export type ContinuousRollRule = "volume" | "calendar" | "open_interest" | "all_expiries";
export type RollAdjustmentMode = "unadjusted" | "back_adjusted_panama" | "ratio_adjusted";

export interface ContinuousSymbolSpec {
  root: string;
  rule: ContinuousRollRule;
  rank: number | null;
}

export interface RollMarkerDto {
  ts_ns: number;
  from_contract: string;
  to_contract: string;
  label: string;
  additive_gap_e9: number;
  ratio_e9: number;
}

export const POPULAR_FRED_SERIES: readonly { symbol: string; title: string }[] = [
  { symbol: "FRED:FEDFUNDS", title: "Federal Funds Effective Rate" },
  { symbol: "FRED:CPIAUCSL", title: "US CPI All Urban Consumers" },
  { symbol: "FRED:DGS10", title: "10-Year Treasury Constant Maturity" },
  { symbol: "FRED:T10Y2Y", title: "10Y-2Y Treasury Yield Spread" },
  { symbol: "FRED:UNRATE", title: "US Unemployment Rate" },
  { symbol: "FRED:M2SL", title: "US M2 Money Stock" },
];

export function parseFredSymbol(symbol: string): string | null {
  const m = /^FRED:([A-Za-z0-9_]{1,64})$/i.exec(symbol.trim());
  return m ? m[1].toUpperCase() : null;
}

export function parseContinuousFuturesSymbol(symbol: string): ContinuousSymbolSpec | null {
  const trimmed = symbol.trim();
  const fut = /^([A-Za-z0-9]+)\.FUT$/i.exec(trimmed);
  if (fut) {
    return { root: fut[1].toUpperCase(), rule: "all_expiries", rank: null };
  }
  const cont = /^([A-Za-z0-9]+)\.([vcn])\.(\d+)$/i.exec(trimmed);
  if (!cont) return null;
  const ruleMap: Record<string, ContinuousRollRule> = {
    v: "volume",
    c: "calendar",
    n: "open_interest",
  };
  return {
    root: cont[1].toUpperCase(),
    rule: ruleMap[cont[2].toLowerCase()],
    rank: Number.parseInt(cont[3], 10),
  };
}
