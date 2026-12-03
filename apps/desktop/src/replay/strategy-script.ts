import type { HistoricalOhlcBar } from "@allegedly/ipc-client";
import {
  closeOpenPosition,
  computeEquity,
  computeUnrealizedPnl,
  createBacktestState,
  evaluateReplayBar,
  executeMarketOrder,
  summarizeBacktest,
  type BacktestConfig,
  type BacktestState,
  type BacktestSummary,
  type ReplaySide,
} from "./backtest-engine";

export interface ScriptStrategyTemplate {
  id: string;
  name: string;
  description: string;
  code: string;
}

export const STRATEGY_SCRIPT_TEMPLATES: readonly ScriptStrategyTemplate[] = [
  {
    id: "ema_rsi",
    name: "EMA Cross + RSI Filter",
    description: "Long on 9/21 EMA cross up while RSI < 70; short on cross down while RSI > 30.",
    code: `// EMA Crossover with RSI filter (Vest / Coinbase)
fast = ema(close, 9)
slow = ema(close, 21)
r = rsi(close, 14)

if crossover(fast, slow) and r < 70:
  buy(0.1, sl=2%, tp=4%)

if crossunder(fast, slow) and r > 30:
  sell(0.1, sl=2%, tp=4%)`,
  },
  {
    id: "vwap_reclaim",
    name: "VWAP Trend Pullback",
    description: "Buy when price crosses back above session VWAP with rising fast EMA.",
    code: `// VWAP Reclaim
v = vwap()
trend = ema(close, 50)

if crossover(close, v) and close > trend:
  buy(0.1, sl=1.5%, tp=3.5%)

if crossunder(close, v) and position == 1:
  close()`,
  },
  {
    id: "donchian",
    name: "Donchian 20-Bar Breakout",
    description: "Breakout above 20-bar high / below 20-bar low with ATR-free fixed bracket.",
    code: `// Donchian Channel Breakout
hi = highest(high, 20)
lo = lowest(low, 20)

if close > hi[1] and position != 1:
  buy(0.1, sl=2.5%, tp=5%)

if close < lo[1] and position != -1:
  sell(0.1, sl=2.5%, tp=5%)`,
  },
];

export const DEFAULT_STRATEGY_SCRIPT = STRATEGY_SCRIPT_TEMPLATES[0].code;

export interface ScriptBacktestResult {
  ok: true;
  state: BacktestState;
  summary: BacktestSummary;
}

export interface ScriptBacktestError {
  ok: false;
  error: string;
  line?: number;
}

export type ScriptBacktestOutcome = ScriptBacktestResult | ScriptBacktestError;

// ---------------------------------------------------------------------------
// Safe Tokenizer & Recursive-Descent Parser (zero eval / zero Function)
// ---------------------------------------------------------------------------

type TokKind =
  | "number"
  | "ident"
  | "op"
  | "lparen"
  | "rparen"
  | "lbracket"
  | "rbracket"
  | "comma"
  | "percent"
  | "eof";

interface Token {
  kind: TokKind;
  value: string;
}

function tokenizeExpr(src: string, lineNum: number): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === " " || ch === "\t") {
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen", value: "(" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen", value: ")" });
      i++;
      continue;
    }
    if (ch === "[") {
      tokens.push({ kind: "lbracket", value: "[" });
      i++;
      continue;
    }
    if (ch === "]") {
      tokens.push({ kind: "rbracket", value: "]" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "comma", value: "," });
      i++;
      continue;
    }
    if (ch === "%") {
      tokens.push({ kind: "percent", value: "%" });
      i++;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
      tokens.push({ kind: "op", value: two });
      i += 2;
      continue;
    }
    if (["+", "-", "*", "/", "<", ">", "!", "="].includes(ch)) {
      tokens.push({ kind: "op", value: ch });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      tokens.push({ kind: "number", value: src.slice(i, j) });
      i = j;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i;
      while (j < src.length && /[a-zA-Z0-9_]/.test(src[j])) j++;
      const word = src.slice(i, j);
      if (word === "and" || word === "or" || word === "not") {
        tokens.push({ kind: "op", value: word });
      } else {
        tokens.push({ kind: "ident", value: word });
      }
      i = j;
      continue;
    }
    throw new ScriptSyntaxError(`Unexpected character '${ch}'`, lineNum);
  }
  tokens.push({ kind: "eof", value: "" });
  return tokens;
}

class ScriptSyntaxError extends Error {
  constructor(
    message: string,
    public readonly line: number,
  ) {
    super(message);
  }
}

type Expr =
  | { type: "num"; value: number }
  | { type: "var"; name: string }
  | { type: "index"; target: Expr; offset: number }
  | { type: "unary"; op: "-" | "!"; expr: Expr }
  | { type: "binary"; op: string; left: Expr; right: Expr }
  | { type: "call"; name: string; args: Expr[] };

class ExprParser {
  private pos = 0;

  constructor(
    private readonly tokens: Token[],
    private readonly line: number,
  ) {}

  private peek(): Token {
    return this.tokens[this.pos] ?? { kind: "eof", value: "" };
  }

  private next(): Token {
    return this.tokens[this.pos++] ?? { kind: "eof", value: "" };
  }

  parse(): Expr {
    const expr = this.parseOr();
    if (this.peek().kind !== "eof") {
      throw new ScriptSyntaxError(`Unexpected token '${this.peek().value}'`, this.line);
    }
    return expr;
  }

  private parseOr(): Expr {
    let left = this.parseAnd();
    while (this.peek().kind === "op" && (this.peek().value === "or" || this.peek().value === "||")) {
      this.next();
      left = { type: "binary", op: "or", left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): Expr {
    let left = this.parseEquality();
    while (this.peek().kind === "op" && (this.peek().value === "and" || this.peek().value === "&&")) {
      this.next();
      left = { type: "binary", op: "and", left, right: this.parseEquality() };
    }
    return left;
  }

  private parseEquality(): Expr {
    let left = this.parseCompare();
    while (this.peek().kind === "op" && (this.peek().value === "==" || this.peek().value === "!=")) {
      const op = this.next().value;
      left = { type: "binary", op, left, right: this.parseCompare() };
    }
    return left;
  }

  private parseCompare(): Expr {
    let left = this.parseAdd();
    while (
      this.peek().kind === "op" &&
      (this.peek().value === "<" ||
        this.peek().value === "<=" ||
        this.peek().value === ">" ||
        this.peek().value === ">=")
    ) {
      const op = this.next().value;
      left = { type: "binary", op, left, right: this.parseAdd() };
    }
    return left;
  }

  private parseAdd(): Expr {
    let left = this.parseMul();
    while (this.peek().kind === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.next().value;
      left = { type: "binary", op, left, right: this.parseMul() };
    }
    return left;
  }

  private parseMul(): Expr {
    let left = this.parseUnary();
    while (this.peek().kind === "op" && (this.peek().value === "*" || this.peek().value === "/")) {
      const op = this.next().value;
      left = { type: "binary", op, left, right: this.parseUnary() };
    }
    return left;
  }

  private parseUnary(): Expr {
    if (this.peek().kind === "op" && (this.peek().value === "-" || this.peek().value === "!" || this.peek().value === "not")) {
      const op = this.next().value === "-" ? "-" : "!";
      return { type: "unary", op, expr: this.parseUnary() };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let expr = this.parsePrimary();
    while (this.peek().kind === "lbracket") {
      this.next();
      const idxTok = this.next();
      if (idxTok.kind !== "number") {
        throw new ScriptSyntaxError("Lookback index must be a non-negative integer (e.g. close[1])", this.line);
      }
      const offset = Number.parseInt(idxTok.value, 10);
      if (!Number.isInteger(offset) || offset < 0) {
        throw new ScriptSyntaxError("Lookback index must be >= 0 (no future look-ahead)", this.line);
      }
      if (this.next().kind !== "rbracket") {
        throw new ScriptSyntaxError("Expected ']'", this.line);
      }
      expr = { type: "index", target: expr, offset };
    }
    return expr;
  }

  private parsePrimary(): Expr {
    const tok = this.peek();
    if (tok.kind === "number") {
      this.next();
      const val = Number.parseFloat(tok.value);
      if (!Number.isFinite(val)) throw new ScriptSyntaxError(`Invalid number '${tok.value}'`, this.line);
      return { type: "num", value: val };
    }
    if (tok.kind === "ident") {
      this.next();
      if (this.peek().kind === "lparen") {
        this.next();
        const args: Expr[] = [];
        if (this.peek().kind !== "rparen") {
          while (true) {
            args.push(this.parseOr());
            if (this.peek().kind === "comma") {
              this.next();
              continue;
            }
            break;
          }
        }
        if (this.next().kind !== "rparen") {
          throw new ScriptSyntaxError(`Expected ')' after ${tok.value}(...)`, this.line);
        }
        return { type: "call", name: tok.value.toLowerCase(), args };
      }
      return { type: "var", name: tok.value };
    }
    if (tok.kind === "lparen") {
      this.next();
      const inner = this.parseOr();
      if (this.next().kind !== "rparen") {
        throw new ScriptSyntaxError("Expected ')'", this.line);
      }
      return inner;
    }
    throw new ScriptSyntaxError(`Expected expression, found '${tok.value || "end of line"}'`, this.line);
  }
}

interface BracketSpec {
  value: number;
  isPercent: boolean;
}

type ActionStmt =
  | { type: "order"; side: ReplaySide; qty: number; sl?: BracketSpec; tp?: BracketSpec; line: number }
  | { type: "close"; line: number };

type Stmt =
  | { type: "assign"; name: string; expr: Expr; line: number }
  | { type: "if"; cond: Expr; actions: ActionStmt[]; line: number }
  | { type: "action"; action: ActionStmt };

function parseOrderAction(raw: string, lineNum: number): ActionStmt {
  const trimmed = raw.trim().replace(/;$/, "");
  if (/^(close|flatten)\s*\(\s*\)$/i.test(trimmed)) {
    return { type: "close", line: lineNum };
  }
  const m = /^(buy|sell|long|short)\s*\((.*)\)$/i.exec(trimmed);
  if (!m) {
    throw new ScriptSyntaxError(`Unknown action '${trimmed}'. Use buy(qty, sl=2%, tp=4%), sell(...), or close().`, lineNum);
  }
  const side: ReplaySide = m[1].toLowerCase() === "buy" || m[1].toLowerCase() === "long" ? "long" : "short";
  const argsRaw = m[2].trim();
  let qty = 0.1;
  let sl: BracketSpec | undefined;
  let tp: BracketSpec | undefined;

  if (argsRaw.length > 0) {
    const parts = argsRaw.split(",").map((p) => p.trim()).filter(Boolean);
    for (const part of parts) {
      const kv = /^(sl|tp|qty)\s*=\s*([0-9.]+)(%?)$/i.exec(part);
      if (kv) {
        const key = kv[1].toLowerCase();
        const num = Number.parseFloat(kv[2]);
        const isPercent = kv[3] === "%";
        if (!Number.isFinite(num) || num <= 0) {
          throw new ScriptSyntaxError(`Invalid ${key} value '${kv[2]}'`, lineNum);
        }
        if (key === "qty") qty = num;
        else if (key === "sl") sl = { value: num, isPercent };
        else if (key === "tp") tp = { value: num, isPercent };
      } else {
        const num = Number.parseFloat(part);
        if (!Number.isFinite(num) || num <= 0) {
          throw new ScriptSyntaxError(`Invalid order quantity '${part}'`, lineNum);
        }
        qty = num;
      }
    }
  }

  return { type: "order", side, qty, sl, tp, line: lineNum };
}

function parseProgram(source: string): Stmt[] {
  const lines = source.split(/\r?\n/);
  const stmts: Stmt[] = [];
  let activeIf: { type: "if"; cond: Expr; actions: ActionStmt[]; line: number; baseIndent: number } | null = null;

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const rawLine = lines[idx].replace(/\/\/.*$/, "").replace(/#.*$/, "");
    if (!rawLine.trim()) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const trimmed = rawLine.trim();

    if (activeIf && indent > activeIf.baseIndent) {
      activeIf.actions.push(parseOrderAction(trimmed, lineNum));
      continue;
    }
    if (activeIf) {
      if (activeIf.actions.length === 0) {
        throw new ScriptSyntaxError("Empty 'if' block — indent an action like buy(0.1) on the next line", activeIf.line);
      }
      stmts.push({ type: "if", cond: activeIf.cond, actions: activeIf.actions, line: activeIf.line });
      activeIf = null;
    }

    // Inline: `if <cond> then <action>`
    const inlineIf = /^if\s+(.+?)\s+then\s+(.+)$/i.exec(trimmed);
    if (inlineIf) {
      const cond = new ExprParser(tokenizeExpr(inlineIf[1], lineNum), lineNum).parse();
      const action = parseOrderAction(inlineIf[2], lineNum);
      stmts.push({ type: "if", cond, actions: [action], line: lineNum });
      continue;
    }

    // Block: `if <cond>:`
    const blockIf = /^if\s+(.+):$/i.exec(trimmed);
    if (blockIf) {
      const cond = new ExprParser(tokenizeExpr(blockIf[1], lineNum), lineNum).parse();
      activeIf = { type: "if", cond, actions: [], line: lineNum, baseIndent: indent };
      continue;
    }

    // Assignment: `name = expr`
    const assign = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/.exec(trimmed);
    if (assign && !trimmed.startsWith("if ")) {
      const expr = new ExprParser(tokenizeExpr(assign[2], lineNum), lineNum).parse();
      stmts.push({ type: "assign", name: assign[1], expr, line: lineNum });
      continue;
    }

    // Standalone action
    stmts.push({ type: "action", action: parseOrderAction(trimmed, lineNum) });
  }

  if (activeIf) {
    if (activeIf.actions.length === 0) {
      throw new ScriptSyntaxError("Empty 'if' block — indent an action like buy(0.1) on the next line", activeIf.line);
    }
    stmts.push({ type: "if", cond: activeIf.cond, actions: activeIf.actions, line: activeIf.line });
  }

  if (stmts.length === 0) {
    throw new ScriptSyntaxError("Script is empty", 1);
  }
  return stmts;
}

// ---------------------------------------------------------------------------
// Fast Indicator Precomputation & Sandboxed Bar-by-Bar Execution
// ---------------------------------------------------------------------------

function calcSma(series: readonly number[], len: number): number[] {
  const n = Math.max(1, Math.round(len));
  const out = new Array<number>(series.length).fill(Number.NaN);
  let sum = 0;
  for (let i = 0; i < series.length; i++) {
    sum += series[i];
    if (i >= n) sum -= series[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

function calcEma(series: readonly number[], len: number): number[] {
  const n = Math.max(1, Math.round(len));
  const out = new Array<number>(series.length).fill(Number.NaN);
  if (series.length === 0) return out;
  const k = 2 / (n + 1);
  let ema = series[0];
  out[0] = ema;
  for (let i = 1; i < series.length; i++) {
    ema = series[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcRsi(series: readonly number[], len: number): number[] {
  const n = Math.max(1, Math.round(len));
  const out = new Array<number>(series.length).fill(Number.NaN);
  if (series.length <= n) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= n; i++) {
    const d = series[i] - series[i - 1];
    if (d >= 0) gainSum += d;
    else lossSum -= d;
  }
  let avgGain = gainSum / n;
  let avgLoss = lossSum / n;
  out[n] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = n + 1; i < series.length; i++) {
    const d = series[i] - series[i - 1];
    avgGain = (avgGain * (n - 1) + (d > 0 ? d : 0)) / n;
    avgLoss = (avgLoss * (n - 1) + (d < 0 ? -d : 0)) / n;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function calcHighest(series: readonly number[], len: number): number[] {
  const n = Math.max(1, Math.round(len));
  const out = new Array<number>(series.length).fill(Number.NaN);
  for (let i = 0; i < series.length; i++) {
    if (i < n - 1) continue;
    let hi = -Infinity;
    for (let j = i - n + 1; j <= i; j++) {
      if (series[j] > hi) hi = series[j];
    }
    out[i] = hi;
  }
  return out;
}

function calcLowest(series: readonly number[], len: number): number[] {
  const n = Math.max(1, Math.round(len));
  const out = new Array<number>(series.length).fill(Number.NaN);
  for (let i = 0; i < series.length; i++) {
    if (i < n - 1) continue;
    let lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) {
      if (series[j] < lo) lo = series[j];
    }
    out[i] = lo;
  }
  return out;
}

function calcAtr(bars: readonly HistoricalOhlcBar[], len: number): number[] {
  const n = Math.max(1, Math.round(len));
  const tr = bars.map((b, i) => {
    if (i === 0) return b.high - b.low;
    const prevClose = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose));
  });
  return calcEma(tr, n);
}

function calcSessionVwap(bars: readonly HistoricalOhlcBar[]): number[] {
  const out = new Array<number>(bars.length).fill(Number.NaN);
  let curDay = -1;
  let cumPv = 0;
  let cumVol = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const day = Math.floor(b.time / 86_400);
    if (day !== curDay) {
      curDay = day;
      cumPv = 0;
      cumVol = 0;
    }
    const hlc3 = (b.high + b.low + b.close) / 3;
    const vol = b.volume > 0 ? b.volume : 1;
    cumPv += hlc3 * vol;
    cumVol += vol;
    out[i] = cumVol > 0 ? cumPv / cumVol : hlc3;
  }
  return out;
}

const MAX_SCRIPT_OPS = 2_000_000;

export function runCustomStrategyScript(
  bars: readonly HistoricalOhlcBar[],
  script: string,
  config: Partial<BacktestConfig> = {},
): ScriptBacktestOutcome {
  if (bars.length < 2) {
    return { ok: false, error: "Need at least 2 candles loaded to run a strategy script." };
  }

  let program: Stmt[];
  try {
    program = parseProgram(script);
  } catch (err) {
    if (err instanceof ScriptSyntaxError) {
      return { ok: false, error: `Line ${err.line}: ${err.message}`, line: err.line };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const baseSeries: Record<string, number[]> = {
    open: bars.map((b) => b.open),
    high: bars.map((b) => b.high),
    low: bars.map((b) => b.low),
    close: bars.map((b) => b.close),
    volume: bars.map((b) => b.volume),
    hl2: bars.map((b) => (b.high + b.low) / 2),
    hlc3: bars.map((b) => (b.high + b.low + b.close) / 3),
    ohlc4: bars.map((b) => (b.open + b.high + b.low + b.close) / 4),
  };

  const indicatorCache = new Map<string, number[]>();
  const userVars = new Map<string, number[]>();
  let ops = 0;

  const getSeriesArray = (expr: Expr, line: number): number[] => {
    if (expr.type === "var") {
      if (expr.name in baseSeries) return baseSeries[expr.name];
      const u = userVars.get(expr.name);
      if (u) return u;
    }
    throw new ScriptSyntaxError("Indicator source must be a price series (close, high, low, open, hl2, hlc3) or variable", line);
  };

  let state = createBacktestState(config);

  const evalExpr = (expr: Expr, barIdx: number, line: number): number => {
    if (++ops > MAX_SCRIPT_OPS) {
      throw new ScriptSyntaxError("Script instruction limit exceeded", line);
    }
    if (barIdx < 0) return Number.NaN;
    switch (expr.type) {
      case "num":
        return expr.value;
      case "var": {
        if (expr.name === "bar_index") return barIdx;
        if (expr.name === "position") {
          return state.position ? (state.position.side === "long" ? 1 : -1) : 0;
        }
        if (expr.name === "entry_price") return state.position?.entryPrice ?? 0;
        if (expr.name === "unrealized_pnl") return computeUnrealizedPnl(state.position, bars[barIdx].close);
        if (expr.name === "equity") return computeEquity(state, bars[barIdx].close);
        if (expr.name in baseSeries) return baseSeries[expr.name][barIdx];
        const u = userVars.get(expr.name);
        if (u) return u[barIdx];
        throw new ScriptSyntaxError(`Unknown variable '${expr.name}'`, line);
      }
      case "index":
        return evalExpr(expr.target, barIdx - expr.offset, line);
      case "unary": {
        const v = evalExpr(expr.expr, barIdx, line);
        return expr.op === "-" ? -v : v ? 0 : 1;
      }
      case "binary": {
        if (expr.op === "and") {
          const l = evalExpr(expr.left, barIdx, line);
          return l && !Number.isNaN(l) ? (evalExpr(expr.right, barIdx, line) ? 1 : 0) : 0;
        }
        if (expr.op === "or") {
          const l = evalExpr(expr.left, barIdx, line);
          return l && !Number.isNaN(l) ? 1 : evalExpr(expr.right, barIdx, line) ? 1 : 0;
        }
        const l = evalExpr(expr.left, barIdx, line);
        const r = evalExpr(expr.right, barIdx, line);
        switch (expr.op) {
          case "+": return l + r;
          case "-": return l - r;
          case "*": return l * r;
          case "/": return r === 0 ? Number.NaN : l / r;
          case "<": return l < r ? 1 : 0;
          case "<=": return l <= r ? 1 : 0;
          case ">": return l > r ? 1 : 0;
          case ">=": return l >= r ? 1 : 0;
          case "==": return l === r ? 1 : 0;
          case "!=": return l !== r ? 1 : 0;
          default: return Number.NaN;
        }
      }
      case "call": {
        const name = expr.name;
        if (name === "abs") return Math.abs(evalExpr(expr.args[0], barIdx, line));
        if (name === "min") return Math.min(evalExpr(expr.args[0], barIdx, line), evalExpr(expr.args[1], barIdx, line));
        if (name === "max") return Math.max(evalExpr(expr.args[0], barIdx, line), evalExpr(expr.args[1], barIdx, line));
        if (name === "crossover") {
          if (expr.args.length !== 2 || barIdx < 1) return 0;
          const prevA = evalExpr(expr.args[0], barIdx - 1, line);
          const prevB = evalExpr(expr.args[1], barIdx - 1, line);
          const curA = evalExpr(expr.args[0], barIdx, line);
          const curB = evalExpr(expr.args[1], barIdx, line);
          return prevA <= prevB && curA > curB ? 1 : 0;
        }
        if (name === "crossunder") {
          if (expr.args.length !== 2 || barIdx < 1) return 0;
          const prevA = evalExpr(expr.args[0], barIdx - 1, line);
          const prevB = evalExpr(expr.args[1], barIdx - 1, line);
          const curA = evalExpr(expr.args[0], barIdx, line);
          const curB = evalExpr(expr.args[1], barIdx, line);
          return prevA >= prevB && curA < curB ? 1 : 0;
        }
        if (name === "vwap") {
          let arr = indicatorCache.get("vwap");
          if (!arr) {
            arr = calcSessionVwap(bars);
            indicatorCache.set("vwap", arr);
          }
          return arr[barIdx];
        }
        if (name === "atr") {
          const len = Math.max(1, Math.round(evalExpr(expr.args[0], barIdx, line)));
          const key = `atr:${len}`;
          let arr = indicatorCache.get(key);
          if (!arr) {
            arr = calcAtr(bars, len);
            indicatorCache.set(key, arr);
          }
          return arr[barIdx];
        }
        if (["sma", "ema", "rsi", "highest", "lowest"].includes(name)) {
          if (expr.args.length !== 2) {
            throw new ScriptSyntaxError(`${name}(source, length) expects 2 arguments`, line);
          }
          const srcName = expr.args[0].type === "var" ? expr.args[0].name : "expr";
          const len = Math.max(1, Math.round(evalExpr(expr.args[1], barIdx, line)));
          const key = `${name}:${srcName}:${len}`;
          let arr = indicatorCache.get(key);
          if (!arr) {
            const srcArr = getSeriesArray(expr.args[0], line);
            if (name === "sma") arr = calcSma(srcArr, len);
            else if (name === "ema") arr = calcEma(srcArr, len);
            else if (name === "rsi") arr = calcRsi(srcArr, len);
            else if (name === "highest") arr = calcHighest(srcArr, len);
            else arr = calcLowest(srcArr, len);
            indicatorCache.set(key, arr);
          }
          return arr[barIdx];
        }
        throw new ScriptSyntaxError(`Unknown function '${name}()'`, line);
      }
    }
  };

  const execAction = (action: ActionStmt, barIdx: number) => {
    const bar = bars[barIdx];
    if (action.type === "close") {
      state = closeOpenPosition(state, bar, barIdx, "manual");
      return;
    }
    const price = bar.close;
    const stopLoss = action.sl
      ? action.sl.isPercent
        ? action.side === "long"
          ? price * (1 - action.sl.value / 100)
          : price * (1 + action.sl.value / 100)
        : action.sl.value
      : undefined;
    const takeProfit = action.tp
      ? action.tp.isPercent
        ? action.side === "long"
          ? price * (1 + action.tp.value / 100)
          : price * (1 - action.tp.value / 100)
        : action.tp.value
      : undefined;

    state = executeMarketOrder(state, {
      side: action.side,
      qty: action.qty,
      bar,
      barIndex: barIdx,
      stopLoss,
      takeProfit,
    });
  };

  try {
    // Pre-allocate user variable series so lookbacks (e.g. `fast[1]`) work cleanly.
    for (const stmt of program) {
      if (stmt.type === "assign" && !userVars.has(stmt.name)) {
        userVars.set(stmt.name, new Array<number>(bars.length).fill(Number.NaN));
      }
    }

    for (let i = 0; i < bars.length; i++) {
      state = evaluateReplayBar(state, bars[i], i);
      for (const stmt of program) {
        if (stmt.type === "assign") {
          const val = evalExpr(stmt.expr, i, stmt.line);
          userVars.get(stmt.name)![i] = val;
        } else if (stmt.type === "if") {
          const cond = evalExpr(stmt.cond, i, stmt.line);
          if (cond && !Number.isNaN(cond)) {
            for (const act of stmt.actions) execAction(act, i);
          }
        } else {
          execAction(stmt.action, i);
        }
      }
    }
  } catch (err) {
    if (err instanceof ScriptSyntaxError) {
      return { ok: false, error: `Line ${err.line}: ${err.message}`, line: err.line };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const lastBar = bars[bars.length - 1];
  if (state.position && lastBar) {
    state = closeOpenPosition(state, lastBar, bars.length - 1, "end_of_data");
  }

  return {
    ok: true,
    state,
    summary: summarizeBacktest(state, lastBar?.close ?? 0),
  };
}
