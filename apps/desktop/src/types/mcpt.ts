export interface DatasetInfo {
  name: string;
  path: string;
  rows: number;
  start_ts: string;
  end_ts: string;
}

export interface HealthResponse {
  status: "ok";
  cpu_count: number;
  strategies: string[];
  datasets: DatasetInfo[];
}

export type McptMetric = "pf" | "sharpe";

export interface McptInitPayload {
  trades: number;
  win_rate: number;
  profit_factor: number | null;
  sharpe: number | null;
  max_drawdown: number;
  real_score: number | null;
  tp_count: number;
  sl_count: number;
  time_stop_count: number;
  long_trades: number;
  short_trades: number;
  long_pf: number | null;
  short_pf: number | null;
  equity_curve: Array<{ ts: string; equity: number }>;
  split_ts?: string | null;
  has_chart?:boolean;
  contributions?: number[];
  correlations?: (number|null)[][];
  gross_profit_factor?: number | null;
  cost_bps?: number;
  params?: Record<string,unknown>;
  portfolio_symbols?: string[];
}

export interface McptProgressPayload {
  completed: number;
  total: number;
  it_per_sec: number;
  current_p_value: number;
  perm_mean: number | null;
  perm_median: number | null;
  better_count: number;
  scores: Array<number | null>;
}

export interface SavedMcptRun extends McptInitPayload, McptProgressPayload {
  is_diagnostic?: boolean;
  csv_path?:string;
  run_id: string;
  created_at: string;
  strategy: string;
  dataset_name: string;
  start_index: number;
  metric: McptMetric;
}

export interface StrategyInfo {
  id: string;
  name: string;
  description: string;
  readonly: boolean;
  default_params: Record<string, unknown>;
  code: string;
  updated_at: string | null;
}

export interface LiveStatus {
  active: boolean | null;
  service: string;
  service_state: string;
  uptime_seconds: number | null;
  db_size_bytes: number | null;
  last_heartbeat_ts: number | null;
  last_bar_ts: number | null;
  active_strategy_count: number;
}

type Baseline={bar_pf?:number|null;win_rate?:number};
export interface PaperParity {
  live_trade_pf: number | null;
  avg_slippage_bps: number | null;
  progress_ratio: number;
  live_trade_count: number;
  baseline_deltas: { win_rate: number | null; trade_pf: number | null; slippage_bps: number | null } | null;
}

export interface LiveStrategy {
  parity?: PaperParity;
  mcpt_meta?:{in_sample?:Baseline;walk_forward?:Baseline};
  id: string;
  name?: string;
  version?: string;
  promoted_at?: string;
  backup_count?: number;
  enabled: boolean;
  symbols: string[];
  params: Record<string, unknown>;
  open_positions: number;
  total_trades: number;
  win_rate: number | null;
  realized_r: number;
  realized_pnl_pct: number;
  last_signal_ts: string | null;
}

export interface OpenPosition {
  id: number;
  symbol: string;
  strategy: string;
  side: "LONG" | "SHORT";
  entry_price: number;
  current_price: number | null;
  current_price_ts: number | null;
  stop_loss: number | null;
  take_profit: number | null;
  unrealized_r: number | null;
  unrealized_pnl_pct: number | null;
  mfe_pct: number | null;
  mae_pct: number | null;
  opened_at: string;
  hold_seconds: number | null;
}

export interface ClosedTrade {
  id: number;
  strategy_id: string;
  strategy: string;
  version: string;
  symbol: string;
  side: "LONG" | "SHORT";
  entry_ts: string;
  exit_ts: string;
  entry_price: number;
  exit_price: number | null;
  realized_r: number | null;
  realized_pnl_pct: number | null;
  mfe_pct: number | null;
  mae_pct: number | null;
  exit_reason: string | null;
  hold_seconds: number | null;
  context_json: string | null;
}

export interface SqlResult {
  columns: string[];
  rows: unknown[][];
  elapsed_ms: number;
}
