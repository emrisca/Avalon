#!/usr/bin/env python3
"""Avalon Node — 24/7 Heatmap Collector & Discord Price Alert Server.

Zero external dependencies (Python 3 stdlib + SQLite3 WAL mode).
Designed to run continuously on a Linux/macOS server over Tailscale.
"""

from __future__ import annotations

import json
import math
import os
import re
import signal
import socket
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

HOST = os.environ.get("AVALON_NODE_HOST", "0.0.0.0")
PORT = int(os.environ.get("AVALON_NODE_PORT", "3848"))
DB_PATH = os.environ.get(
    "AVALON_NODE_DB",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "avalon_node.db"),
)
HEATMAP_INTERVAL_SEC = int(os.environ.get("AVALON_HEATMAP_INTERVAL", "5"))
ALERT_INTERVAL_SEC = int(os.environ.get("AVALON_ALERT_INTERVAL", "3"))
RETENTION_DAYS = int(os.environ.get("AVALON_RETENTION_DAYS", "14"))
MAX_LEVELS_PER_SIDE = 64

VEST_BASE = "https://server-prod.hz.vestmarkets.com/v2"
VEST_HEADERS = {
    "xrestservermm": "restserver0",
    "User-Agent": "avalon-node/1.0",
    "Accept": "application/json",
}

KRAKEN_DEPTH_URL = "https://api.kraken.com/0/public/Depth"
KRAKEN_HEADERS = {
    "User-Agent": "avalon-node/1.0",
    "Accept": "application/json",
}

# Kraken spot L2 pairs + bucket step size for wide, Bookmap-style resting liquidity walls.
# Vest /v2/depth only spans ~$0.50 around mid-price on BTC, whereas Kraken Depth count=500
# spans $3,000-$4,000+ of real institutional resting orders.
SYMBOL_TO_KRAKEN: dict[str, tuple[str, float]] = {
    "BTC/USD": ("XBTUSD", 10.0),
    "ETH/USD": ("ETHUSD", 1.0),
    "SOL/USD": ("SOLUSD", 0.05),
    "XRP/USD": ("XRPUSD", 0.002),
    "DOGE/USD": ("XDGUSD", 0.0002),
    "AVAX/USD": ("AVAXUSD", 0.02),
}

DEFAULT_SYMBOLS = [
    "BTC/USD",
    "ETH/USD",
    "SOL/USD",
    "XRP/USD",
    "DOGE/USD",
    "NVDA",
    "AAPL",
    "TSLA",
    "SPY",
]

SYMBOL_TO_VEST = {
    "BTC/USD": "BTC-PERP",
    "ETH/USD": "ETH-PERP",
    "SOL/USD": "SOL-PERP",
    "XRP/USD": "XRP-PERP",
    "DOGE/USD": "DOGE-PERP",
    "AVAX/USD": "AVAX-PERP",
    "BNB/USD": "BNB-PERP",
    "SUI/USD": "SUI-PERP",
    "NVDA": "NVDA-USD-PERP",
    "AAPL": "AAPL-USD-PERP",
    "TSLA": "TSLA-USD-PERP",
    "SPY": "SPY-USD-PERP",
}

START_TIME = time.time()
STOP_EVENT = threading.Event()
DB_LOCK = threading.Lock()


def vest_wire_symbol(sym: str) -> str:
    up = sym.strip().upper()
    if up in SYMBOL_TO_VEST:
        return SYMBOL_TO_VEST[up]
    if "/" in up:
        return f"{up.split('/')[0]}-PERP"
    return f"{up}-USD-PERP"


def init_db(path: str) -> sqlite3.Connection:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=False, timeout=15)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS config (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS heatmap_snapshots (
            symbol TEXT NOT NULL,
            time_sec INTEGER NOT NULL,
            bids_json TEXT NOT NULL,
            asks_json TEXT NOT NULL,
            PRIMARY KEY (symbol, time_sec)
        );
        CREATE INDEX IF NOT EXISTS idx_heatmap_sym_time
            ON heatmap_snapshots(symbol, time_sec DESC);
        CREATE TABLE IF NOT EXISTS alerts (
            id TEXT PRIMARY KEY,
            symbol TEXT NOT NULL,
            name TEXT NOT NULL,
            operator TEXT NOT NULL,
            target_price REAL NOT NULL,
            trigger_mode TEXT NOT NULL,
            status TEXT NOT NULL,
            message TEXT NOT NULL,
            last_triggered_at REAL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS alert_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            alert_id TEXT NOT NULL,
            symbol TEXT NOT NULL,
            name TEXT NOT NULL,
            operator TEXT NOT NULL,
            target_price REAL NOT NULL,
            trigger_price REAL NOT NULL,
            triggered_at REAL NOT NULL,
            discord_status TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS trades (
            symbol TEXT NOT NULL,
            trade_id TEXT NOT NULL,
            time_ms INTEGER NOT NULL,
            price REAL NOT NULL,
            size REAL NOT NULL,
            side TEXT NOT NULL,
            PRIMARY KEY (symbol, trade_id)
        );
        CREATE INDEX IF NOT EXISTS idx_trades_sym_time
            ON trades(symbol, time_ms DESC);
        CREATE TABLE IF NOT EXISTS gex_snapshots (
            currency TEXT NOT NULL,
            time_sec INTEGER NOT NULL,
            spot REAL NOT NULL,
            net_gex REAL NOT NULL,
            call_wall REAL,
            put_wall REAL,
            gamma_flip REAL,
            max_pain REAL,
            PRIMARY KEY (currency, time_sec)
        );
        CREATE INDEX IF NOT EXISTS idx_gex_ccy_time
            ON gex_snapshots(currency, time_sec DESC);
        CREATE TABLE IF NOT EXISTS candles_1m (
            symbol TEXT NOT NULL,
            time_sec INTEGER NOT NULL,
            open REAL NOT NULL,
            high REAL NOT NULL,
            low REAL NOT NULL,
            close REAL NOT NULL,
            volume REAL NOT NULL,
            PRIMARY KEY (symbol, time_sec)
        );
        CREATE INDEX IF NOT EXISTS idx_candles_sym_time
            ON candles_1m(symbol, time_sec DESC);
        """
    )
    conn.commit()
    return conn


DB = init_db(DB_PATH)
THREAD_LOCAL = threading.local()
HEATMAP_ROW_COUNT = 0
TRADE_ROW_COUNT = 0
GEX_ROW_COUNT = 0
CANDLE_ROW_COUNT = 0
with DB_LOCK:
    HEATMAP_ROW_COUNT = int(DB.execute("SELECT COUNT(*) FROM heatmap_snapshots").fetchone()[0])
    TRADE_ROW_COUNT = int(DB.execute("SELECT COUNT(*) FROM trades").fetchone()[0])
    GEX_ROW_COUNT = int(DB.execute("SELECT COUNT(*) FROM gex_snapshots").fetchone()[0])
    CANDLE_ROW_COUNT = int(DB.execute("SELECT COUNT(*) FROM candles_1m").fetchone()[0])


def get_read_db() -> sqlite3.Connection:
    conn = getattr(THREAD_LOCAL, "read_db", None)
    if conn is None:
        conn = sqlite3.connect(DB_PATH, check_same_thread=False, timeout=15)
        conn.execute("PRAGMA query_only=ON;")
        conn.execute("PRAGMA busy_timeout=10000;")
        THREAD_LOCAL.read_db = conn
    return conn


def get_config(key: str, default: str = "") -> str:
    row = get_read_db().execute("SELECT value FROM config WHERE key = ?", (key,)).fetchone()
    return row[0] if row else default


def set_config(key: str, value: str) -> None:
    with DB_LOCK:
        DB.execute(
            "INSERT INTO config(key, value) VALUES(?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )
        DB.commit()


def get_tracked_symbols() -> list[str]:
    raw = get_config("symbols", "")
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list) and parsed:
                return [str(s).strip().upper() for s in parsed if str(s).strip()]
        except json.JSONDecodeError:
            pass
    return list(DEFAULT_SYMBOLS)


def http_get_json(url: str, headers: dict[str, str], timeout: float = 8.0) -> Any:
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def send_discord_embed(
    webhook_url: str,
    title: str,
    description: str,
    color: int = 0x2962FF,
    fields: list[dict[str, Any]] | None = None,
) -> tuple[bool, str]:
    if not webhook_url or not webhook_url.startswith("https://"):
        return False, "webhook_not_configured"
    payload = {
        "username": "Avalon Alerts",
        "embeds": [
            {
                "title": title,
                "description": description,
                "color": color,
                "fields": fields or [],
                "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "footer": {"text": f"Avalon Node · {socket.gethostname()}"},
            }
        ],
    }
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        webhook_url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "Avalon-Node/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            return True, f"http_{resp.status}"
    except urllib.error.HTTPError as e:
        return False, f"http_{e.code}"
    except Exception as e:
        return False, f"error:{e}"


def parse_depth_levels(raw_levels: Any, descending: bool) -> list[list[float]]:
    out: list[list[float]] = []
    if not isinstance(raw_levels, list):
        return out
    for lv in raw_levels:
        if not isinstance(lv, (list, tuple)) or len(lv) < 2:
            continue
        try:
            p = float(lv[0])
            s = float(lv[1])
            if p > 0 and s > 0:
                out.append([p, s])
        except (ValueError, TypeError):
            continue
    out.sort(key=lambda x: x[0], reverse=descending)
    return out[:MAX_LEVELS_PER_SIDE]


def aggregate_depth_buckets(
    raw_levels: Any,
    bucket_step: float,
    descending: bool,
) -> list[list[float]]:
    buckets: dict[float, float] = {}
    if not isinstance(raw_levels, list):
        return []
    for lv in raw_levels:
        if not isinstance(lv, (list, tuple)) or len(lv) < 2:
            continue
        try:
            p = float(lv[0])
            s = float(lv[1])
            if p <= 0 or s <= 0:
                continue
            b = round(round(p / bucket_step) * bucket_step, 6)
            buckets[b] = buckets.get(b, 0.0) + s
        except (ValueError, TypeError):
            continue
    out = [[p, round(s, 6)] for p, s in buckets.items()]
    out.sort(key=lambda x: x[0], reverse=descending)
    return out[:MAX_LEVELS_PER_SIDE]


def fetch_symbol_depth(sym: str) -> tuple[list[list[float]], list[list[float]]]:
    kraken_info = SYMBOL_TO_KRAKEN.get(sym)
    if kraken_info is not None:
        pair, step = kraken_info
        url = f"{KRAKEN_DEPTH_URL}?pair={urllib.parse.quote(pair)}&count=500"
        data = http_get_json(url, KRAKEN_HEADERS, timeout=6.0)
        res = data.get("result") or {}
        if isinstance(res, dict) and res:
            book = next(iter(res.values()))
            bids = aggregate_depth_buckets(book.get("bids"), step, descending=True)
            asks = aggregate_depth_buckets(book.get("asks"), step, descending=False)
            if bids or asks:
                return bids, asks

    wire = vest_wire_symbol(sym)
    url = f"{VEST_BASE}/depth?symbol={urllib.parse.quote(wire)}&limit=100"
    data = http_get_json(url, VEST_HEADERS, timeout=6.0)
    bids = parse_depth_levels(data.get("bids"), descending=True)
    asks = parse_depth_levels(data.get("asks"), descending=False)
    return bids, asks


def heatmap_collector_loop() -> None:
    last_prune = 0.0
    while not STOP_EVENT.is_set():
        loop_start = time.time()
        symbols = get_tracked_symbols()
        now_sec = int(loop_start)
        bucket_sec = (now_sec // HEATMAP_INTERVAL_SEC) * HEATMAP_INTERVAL_SEC

        rows_to_insert: list[tuple[str, int, str, str]] = []
        for sym in symbols:
            if STOP_EVENT.is_set():
                break
            try:
                bids, asks = fetch_symbol_depth(sym)
                if bids or asks:
                    rows_to_insert.append(
                        (
                            sym,
                            bucket_sec,
                            json.dumps(bids, separators=(",", ":")),
                            json.dumps(asks, separators=(",", ":")),
                        )
                    )
            except Exception:
                continue

        if rows_to_insert:
            global HEATMAP_ROW_COUNT
            with DB_LOCK:
                DB.executemany(
                    "INSERT OR REPLACE INTO heatmap_snapshots(symbol, time_sec, bids_json, asks_json) "
                    "VALUES(?, ?, ?, ?)",
                    rows_to_insert,
                )
                HEATMAP_ROW_COUNT += len(rows_to_insert)
                if loop_start - last_prune > 3600:
                    cutoff = int(loop_start - RETENTION_DAYS * 86400)
                    cur = DB.execute("DELETE FROM heatmap_snapshots WHERE time_sec < ?", (cutoff,))
                    if cur.rowcount and cur.rowcount > 0:
                        HEATMAP_ROW_COUNT = max(0, HEATMAP_ROW_COUNT - cur.rowcount)
                    last_prune = loop_start
                DB.commit()

        elapsed = time.time() - loop_start
        STOP_EVENT.wait(max(0.5, HEATMAP_INTERVAL_SEC - elapsed))


def check_condition(operator: str, prev_px: float | None, cur_px: float, target: float) -> bool:
    op = operator.lower().strip()
    if op in ("crossing_up", "crosses_above"):
        return prev_px is not None and prev_px < target <= cur_px
    if op in ("crossing_down", "crosses_below"):
        return prev_px is not None and prev_px > target >= cur_px
    if op in ("crossing", "crosses"):
        return prev_px is not None and (
            (prev_px < target <= cur_px) or (prev_px > target >= cur_px)
        )
    if op in ("greater_than", "above"):
        return cur_px > target and (prev_px is None or prev_px <= target)
    if op in ("less_than", "below"):
        return cur_px < target and (prev_px is None or prev_px >= target)
    return False


LATEST_PRICES: dict[str, float] = {}


def alert_watcher_loop() -> None:
    prev_prices: dict[str, float] = {}
    while not STOP_EVENT.is_set():
        loop_start = time.time()
        try:
            data = http_get_json(f"{VEST_BASE}/ticker/latest", VEST_HEADERS, timeout=6.0)
            tickers = data if isinstance(data, list) else data.get("tickers", [])
            wire_to_px: dict[str, float] = {}
            for item in tickers:
                wire = str(item.get("symbol", "")).upper()
                px_raw = item.get("markPrice") or item.get("indexPrice") or item.get("lastPrice")
                if wire and px_raw is not None:
                    try:
                        px = float(px_raw)
                        if px > 0:
                            wire_to_px[wire] = px
                    except (ValueError, TypeError):
                        pass

            with DB_LOCK:
                active_alerts = DB.execute(
                    "SELECT id, symbol, name, operator, target_price, trigger_mode, message, last_triggered_at "
                    "FROM alerts WHERE status = 'active'"
                ).fetchall()

            webhook_url = get_config("discord_webhook_url", "")
            now = time.time()

            for sym in get_tracked_symbols():
                px = wire_to_px.get(vest_wire_symbol(sym))
                if px:
                    LATEST_PRICES[sym] = px

            for row in active_alerts:
                al_id, sym, name, op, target, mode, msg, last_trig = row
                wire = vest_wire_symbol(sym)
                cur_px = wire_to_px.get(wire)
                if cur_px is None:
                    continue
                LATEST_PRICES[sym] = cur_px
                prev_px = prev_prices.get(wire)

                # Cooldown for repeatable alerts (60s)
                if mode != "only_once" and (now - float(last_trig or 0)) < 60:
                    continue

                if check_condition(op, prev_px, cur_px, float(target)):
                    is_up = cur_px >= float(target)
                    ok, status = send_discord_embed(
                        webhook_url,
                        title=f"{sym} Alert Triggered",
                        description=msg or f"{name} ({op.replace('_', ' ')} {target:,.2f})",
                        color=0x089981 if is_up else 0xF23645,
                        fields=[
                            {"name": "Symbol", "value": sym, "inline": True},
                            {"name": "Trigger Price", "value": f"{cur_px:,.4f}", "inline": True},
                            {"name": "Target", "value": f"{float(target):,.4f}", "inline": True},
                        ],
                    )
                    with DB_LOCK:
                        new_status = "triggered" if mode == "only_once" else "active"
                        DB.execute(
                            "UPDATE alerts SET status = ?, last_triggered_at = ? WHERE id = ?",
                            (new_status, now, al_id),
                        )
                        DB.execute(
                            "INSERT INTO alert_logs(alert_id, symbol, name, operator, target_price, trigger_price, triggered_at, discord_status) "
                            "VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
                            (al_id, sym, name, op, float(target), cur_px, now, status if ok else f"fail:{status}"),
                        )
                        DB.commit()

            prev_prices = wire_to_px
        except Exception:
            pass

        elapsed = time.time() - loop_start
        STOP_EVENT.wait(max(0.5, ALERT_INTERVAL_SEC - elapsed))


# ── 1. 24/7 Trade & Footprint Recorder ────────────────────────────────────────
KRAKEN_TRADES_URL = "https://api.kraken.com/0/public/Trades"
TRADE_INTERVAL_SEC = int(os.environ.get("AVALON_TRADE_INTERVAL", "10"))
TRADE_RETENTION_DAYS = int(os.environ.get("AVALON_TRADE_RETENTION_DAYS", "7"))


def trade_collector_loop() -> None:
    global TRADE_ROW_COUNT
    kraken_cursors: dict[str, str] = {}
    last_prune = 0.0

    while not STOP_EVENT.is_set():
        loop_start = time.time()
        symbols = get_tracked_symbols()
        batch: list[tuple[str, str, int, float, float, str]] = []

        for sym in symbols:
            if STOP_EVENT.is_set():
                break
            try:
                kraken_info = SYMBOL_TO_KRAKEN.get(sym)
                if kraken_info is not None:
                    pair, _ = kraken_info
                    since = kraken_cursors.get(sym)
                    url = f"{KRAKEN_TRADES_URL}?pair={urllib.parse.quote(pair)}"
                    if since:
                        url += f"&since={urllib.parse.quote(since)}"
                    data = http_get_json(url, KRAKEN_HEADERS, timeout=7.0)
                    res = data.get("result") or {}
                    if isinstance(res, dict):
                        last_cur = res.get("last")
                        if last_cur:
                            kraken_cursors[sym] = str(last_cur)
                        for k, v in res.items():
                            if k == "last" or not isinstance(v, list):
                                continue
                            # Keep at most 250 latest trades per poll on initial boot
                            rows_slice = v[-250:] if not since else v
                            for idx, tr in enumerate(rows_slice):
                                if not isinstance(tr, list) or len(tr) < 4:
                                    continue
                                px = float(tr[0])
                                sz = float(tr[1])
                                ts_ms = int(float(tr[2]) * 1000.0)
                                side = "buy" if str(tr[3]).lower() == "b" else "sell"
                                tid = f"k:{ts_ms}:{px}:{sz}:{idx}"
                                if px > 0 and sz > 0 and ts_ms > 0:
                                    batch.append((sym, tid, ts_ms, px, sz, side))
                else:
                    wire = vest_wire_symbol(sym)
                    url = f"{VEST_BASE}/trades?symbol={urllib.parse.quote(wire)}&limit=100"
                    data = http_get_json(url, VEST_HEADERS, timeout=6.0)
                    rows = data if isinstance(data, list) else data.get("data", [])
                    for tr in rows:
                        if not isinstance(tr, dict):
                            continue
                        px = float(tr.get("price") or 0)
                        sz = float(tr.get("qty") or tr.get("size") or 0)
                        ts_ms = int(tr.get("time") or tr.get("timestamp") or 0)
                        tid = str(tr.get("id") or f"v:{ts_ms}:{px}:{sz}")
                        side = "sell" if tr.get("isBuyerMaker") else "buy"
                        if px > 0 and sz > 0 and ts_ms > 0:
                            batch.append((sym, tid, ts_ms, px, sz, side))
            except Exception:
                continue

        if batch:
            with DB_LOCK:
                before = DB.total_changes
                DB.executemany(
                    "INSERT OR IGNORE INTO trades(symbol, trade_id, time_ms, price, size, side) "
                    "VALUES(?, ?, ?, ?, ?, ?)",
                    batch,
                )
                TRADE_ROW_COUNT += max(0, DB.total_changes - before)
                if loop_start - last_prune > 3600:
                    cutoff_ms = int((loop_start - TRADE_RETENTION_DAYS * 86400) * 1000)
                    cur = DB.execute("DELETE FROM trades WHERE time_ms < ?", (cutoff_ms,))
                    if cur.rowcount and cur.rowcount > 0:
                        TRADE_ROW_COUNT = max(0, TRADE_ROW_COUNT - cur.rowcount)
                    last_prune = loop_start
                DB.commit()

        elapsed = time.time() - loop_start
        STOP_EVENT.wait(max(1.0, TRADE_INTERVAL_SEC - elapsed))


# ── 2. 24/7 Deribit GEX History Recorder ──────────────────────────────────────
DERIBIT_BOOK_URL = "https://www.deribit.com/api/v2/public/get_book_summary_by_currency"
GEX_INTERVAL_SEC = int(os.environ.get("AVALON_GEX_INTERVAL", "300"))
GEX_RETENTION_DAYS = int(os.environ.get("AVALON_GEX_RETENTION_DAYS", "90"))
MONTH_MAP = {
    "JAN": 1, "FEB": 2, "MAR": 3, "APR": 4, "MAY": 5, "JUN": 6,
    "JUL": 7, "AUG": 8, "SEP": 9, "OCT": 10, "NOV": 11, "DEC": 12,
}
EXPIRY_RE = re.compile(r"^(\d{1,2})([A-Z]{3})(\d{2})$")


def compute_deribit_gex(currency: str) -> dict[str, Any] | None:
    url = f"{DERIBIT_BOOK_URL}?currency={urllib.parse.quote(currency)}&kind=option"
    data = http_get_json(url, {"User-Agent": "avalon-node/1.0"}, timeout=10.0)
    rows = data.get("result") or []
    if not rows:
        return None
    now_sec = time.time()
    spot = 0.0
    by_strike: dict[float, float] = {}
    oi_by_strike_cp: dict[float, list[float]] = {}  # strike -> [call_oi, put_oi]

    for row in rows:
        oi = float(row.get("open_interest") or 0)
        mark_iv = float(row.get("mark_iv") or 0)
        und = float(row.get("underlying_price") or 0)
        if oi <= 0 or mark_iv <= 0 or und <= 0:
            continue
        parts = str(row.get("instrument_name") or "").split("-")
        if len(parts) != 4:
            continue
        m = EXPIRY_RE.match(parts[1])
        if not m:
            continue
        try:
            strike = float(parts[2])
        except ValueError:
            continue
        cp = parts[3]
        day, mon_s, yr_s = int(m.group(1)), m.group(2), int(m.group(3))
        mon = MONTH_MAP.get(mon_s)
        if not mon or strike <= 0:
            continue
        exp_ts = datetime(2000 + yr_s, mon, day, 8, 0, tzinfo=timezone.utc).timestamp()
        t_y = (exp_ts - now_sec) / (365.0 * 86400.0)
        if t_y <= 0.0005 or t_y > 1.5:
            continue
        spot = und
        iv = mark_iv / 100.0
        sq = math.sqrt(t_y)
        d1 = (math.log(spot / strike) + 0.5 * iv * iv * t_y) / (iv * sq)
        gamma = math.exp(-0.5 * d1 * d1) / (math.sqrt(2.0 * math.pi) * spot * iv * sq)
        gex = gamma * oi * spot * spot * 0.01 * (1.0 if cp == "C" else -1.0)
        by_strike[strike] = by_strike.get(strike, 0.0) + gex
        pair = oi_by_strike_cp.setdefault(strike, [0.0, 0.0])
        if cp == "C":
            pair[0] += oi
        else:
            pair[1] += oi

    if spot <= 0 or not by_strike:
        return None

    sorted_strikes = sorted(by_strike.items())
    net_gex = 0.0
    call_wall: float | None = None
    put_wall: float | None = None
    max_pos = 0.0
    max_neg = 0.0
    for k, g in sorted_strikes:
        net_gex += g
        if g > max_pos:
            max_pos = g
            call_wall = k
        if g < max_neg:
            max_neg = g
            put_wall = k

    gamma_flip: float | None = None
    for i in range(1, len(sorted_strikes)):
        k1, g1 = sorted_strikes[i - 1]
        k2, g2 = sorted_strikes[i]
        if (g1 < 0 <= g2) or (g1 >= 0 > g2):
            denom = g2 - g1
            gamma_flip = k1 + (k2 - k1) * (-g1 / denom) if denom != 0 else k1
            break

    # Max Pain: strike minimizing total option buyer payout
    max_pain: float | None = None
    min_payout = float("inf")
    all_k = [k for k, _ in sorted_strikes]
    for cand in all_k:
        payout = 0.0
        for k, (c_oi, p_oi) in oi_by_strike_cp.items():
            if cand > k:
                payout += (cand - k) * c_oi
            elif cand < k:
                payout += (k - cand) * p_oi
        if payout < min_payout:
            min_payout = payout
            max_pain = cand

    return {
        "currency": currency,
        "time_sec": int(now_sec // 60) * 60,
        "spot": round(spot, 2),
        "net_gex": round(net_gex, 2),
        "call_wall": call_wall,
        "put_wall": put_wall,
        "gamma_flip": round(gamma_flip, 2) if gamma_flip is not None else None,
        "max_pain": max_pain,
    }


def gex_collector_loop() -> None:
    global GEX_ROW_COUNT
    while not STOP_EVENT.is_set():
        loop_start = time.time()
        for ccy in ("BTC", "ETH"):
            if STOP_EVENT.is_set():
                break
            try:
                snap = compute_deribit_gex(ccy)
                if snap:
                    with DB_LOCK:
                        before = DB.total_changes
                        DB.execute(
                            "INSERT OR REPLACE INTO gex_snapshots"
                            "(currency, time_sec, spot, net_gex, call_wall, put_wall, gamma_flip, max_pain) "
                            "VALUES(?, ?, ?, ?, ?, ?, ?, ?)",
                            (
                                snap["currency"],
                                snap["time_sec"],
                                snap["spot"],
                                snap["net_gex"],
                                snap["call_wall"],
                                snap["put_wall"],
                                snap["gamma_flip"],
                                snap["max_pain"],
                            ),
                        )
                        GEX_ROW_COUNT += max(0, DB.total_changes - before)
                        cutoff = int(loop_start - GEX_RETENTION_DAYS * 86400)
                        DB.execute("DELETE FROM gex_snapshots WHERE time_sec < ?", (cutoff,))
                        DB.commit()
            except Exception:
                continue

        elapsed = time.time() - loop_start
        STOP_EVENT.wait(max(5.0, GEX_INTERVAL_SEC - elapsed))


# ── 3. 24/7 Local 1-Minute Candle Archive (Bar Replay) ───────────────────────
CANDLE_INTERVAL_SEC = int(os.environ.get("AVALON_CANDLE_INTERVAL", "60"))
CANDLE_RETENTION_DAYS = int(os.environ.get("AVALON_CANDLE_RETENTION_DAYS", "90"))


def candle_collector_loop() -> None:
    global CANDLE_ROW_COUNT
    first_pass = True
    while not STOP_EVENT.is_set():
        loop_start = time.time()
        symbols = get_tracked_symbols()
        limit = 240 if first_pass else 6
        batch: list[tuple[str, int, float, float, float, float, float]] = []

        for sym in symbols:
            if STOP_EVENT.is_set():
                break
            try:
                wire = vest_wire_symbol(sym)
                url = f"{VEST_BASE}/klines?symbol={urllib.parse.quote(wire)}&interval=1m&limit={limit}"
                data = http_get_json(url, VEST_HEADERS, timeout=7.0)
                rows = data if isinstance(data, list) else data.get("data", [])
                for row in rows:
                    if not isinstance(row, list) or len(row) < 6:
                        continue
                    t_sec = int(float(row[0]) / 1000.0)
                    o, h, l, c, v = float(row[1]), float(row[2]), float(row[3]), float(row[4]), float(row[5] or 0)
                    if t_sec > 0 and c > 0:
                        batch.append((sym, t_sec, o, h, l, c, v))
            except Exception:
                continue

        if batch:
            with DB_LOCK:
                before = DB.total_changes
                DB.executemany(
                    "INSERT OR REPLACE INTO candles_1m(symbol, time_sec, open, high, low, close, volume) "
                    "VALUES(?, ?, ?, ?, ?, ?, ?)",
                    batch,
                )
                CANDLE_ROW_COUNT = int(DB.execute("SELECT COUNT(*) FROM candles_1m").fetchone()[0])
                cutoff = int(loop_start - CANDLE_RETENTION_DAYS * 86400)
                DB.execute("DELETE FROM candles_1m WHERE time_sec < ?", (cutoff,))
                DB.commit()

        first_pass = False
        elapsed = time.time() - loop_start
        STOP_EVENT.wait(max(5.0, CANDLE_INTERVAL_SEC - elapsed))


class AvalonNodeHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def _send_json(self, code: int, payload: Any) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def _read_json(self) -> Any:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 2_000_000:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        qs = urllib.parse.parse_qs(parsed.query)

        if parsed.path in ("/", "/api/health"):
            rdb = get_read_db()
            al_rows = rdb.execute("SELECT COUNT(*) FROM alerts WHERE status = 'active'").fetchone()[0]
            log_rows = rdb.execute("SELECT COUNT(*) FROM alert_logs").fetchone()[0]
            webhook = get_config("discord_webhook_url", "")
            self._send_json(
                200,
                {
                    "ok": True,
                    "service": "avalon-node",
                    "hostname": socket.gethostname(),
                    "uptime_sec": int(time.time() - START_TIME),
                    "symbols": get_tracked_symbols(),
                    "heatmap_rows": HEATMAP_ROW_COUNT,
                    "trade_rows": TRADE_ROW_COUNT,
                    "gex_rows": GEX_ROW_COUNT,
                    "candle_rows": CANDLE_ROW_COUNT,
                    "active_alerts": al_rows,
                    "alert_logs": log_rows,
                    "discord_configured": bool(webhook.startswith("https://")),
                },
            )
            return

        if parsed.path == "/api/config":
            webhook = get_config("discord_webhook_url", "")
            masked = f"{webhook[:38]}...{webhook[-6:]}" if len(webhook) > 48 else ("configured" if webhook else "")
            self._send_json(
                200,
                {
                    "symbols": get_tracked_symbols(),
                    "discord_configured": bool(webhook.startswith("https://")),
                    "discord_webhook_masked": masked,
                    "heatmap_interval_sec": HEATMAP_INTERVAL_SEC,
                    "retention_days": RETENTION_DAYS,
                },
            )
            return

        if parsed.path == "/api/heatmap":
            sym = (qs.get("symbol", ["BTC/USD"])[0] or "BTC/USD").strip().upper()
            since = int(qs.get("since", ["0"])[0] or 0)
            limit = max(1, min(3000, int(qs.get("limit", ["1200"])[0] or 1200)))
            step = max(0, min(3600, int(qs.get("step", ["0"])[0] or 0)))
            rdb = get_read_db()
            if step > HEATMAP_INTERVAL_SEC:
                # Two-phase index-only scan: pick 1 timestamp per `step` bucket from the covering index,
                # then fetch JSON payloads only for those selected timestamps (fast even on 100MB+ DBs).
                eff_since = since if since > 0 else max(0, int(time.time()) - limit * step - 3600)
                t_rows = rdb.execute(
                    "SELECT time_sec FROM heatmap_snapshots "
                    "WHERE symbol = ? AND time_sec >= ? ORDER BY time_sec DESC",
                    (sym, eff_since),
                ).fetchall()
                selected_ts: list[int] = []
                last_bucket: int | None = None
                for (t_val,) in t_rows:
                    b = int(t_val) // step
                    if b != last_bucket:
                        selected_ts.append(int(t_val))
                        last_bucket = b
                        if len(selected_ts) >= limit:
                            break
                selected_ts.reverse()
                rows = []
                # Fetch in chunks of 400 to stay well under SQLite variable limit
                for i in range(0, len(selected_ts), 400):
                    chunk = selected_ts[i : i + 400]
                    placeholders = ",".join("?" for _ in chunk)
                    rows.extend(
                        rdb.execute(
                            f"SELECT time_sec, bids_json, asks_json FROM heatmap_snapshots "
                            f"WHERE symbol = ? AND time_sec IN ({placeholders}) ORDER BY time_sec ASC",
                            [sym, *chunk],
                        ).fetchall()
                    )
            else:
                rows = rdb.execute(
                    "SELECT time_sec, bids_json, asks_json FROM heatmap_snapshots "
                    "WHERE symbol = ? AND time_sec >= ? ORDER BY time_sec DESC LIMIT ?",
                    (sym, since, limit),
                ).fetchall()
                rows.reverse()
            columns = [
                {
                    "timeSec": int(r[0]),
                    "bids": json.loads(r[1]),
                    "asks": json.loads(r[2]),
                }
                for r in rows
            ]
            self._send_json(200, {"symbol": sym, "count": len(columns), "columns": columns})
            return

        if parsed.path == "/api/trades":
            sym = (qs.get("symbol", ["BTC/USD"])[0] or "BTC/USD").strip().upper()
            since_ms = int(qs.get("since_ms", ["0"])[0] or 0)
            limit = max(1, min(10000, int(qs.get("limit", ["3000"])[0] or 3000)))
            rdb = get_read_db()
            rows = rdb.execute(
                "SELECT time_ms, price, size, side FROM trades "
                "WHERE symbol = ? AND time_ms >= ? ORDER BY time_ms DESC LIMIT ?",
                (sym, since_ms, limit),
            ).fetchall()
            rows.reverse()
            trades = [
                {
                    "timeMs": int(r[0]),
                    "timeSec": int(r[0] // 1000),
                    "price": float(r[1]),
                    "size": float(r[2]),
                    "side": str(r[3]),
                }
                for r in rows
            ]
            self._send_json(200, {"symbol": sym, "count": len(trades), "trades": trades})
            return

        if parsed.path == "/api/gex/history":
            ccy = (qs.get("currency", ["BTC"])[0] or "BTC").strip().upper()
            limit = max(1, min(2000, int(qs.get("limit", ["500"])[0] or 500)))
            rdb = get_read_db()
            rows = rdb.execute(
                "SELECT time_sec, spot, net_gex, call_wall, put_wall, gamma_flip, max_pain "
                "FROM gex_snapshots WHERE currency = ? ORDER BY time_sec DESC LIMIT ?",
                (ccy, limit),
            ).fetchall()
            rows.reverse()
            snaps = [
                {
                    "timeSec": int(r[0]),
                    "spot": float(r[1]),
                    "netGex": float(r[2]),
                    "callWall": r[3],
                    "putWall": r[4],
                    "gammaFlip": r[5],
                    "maxPain": r[6],
                }
                for r in rows
            ]
            self._send_json(200, {"currency": ccy, "count": len(snaps), "snapshots": snaps})
            return

        if parsed.path == "/api/candles":
            sym = (qs.get("symbol", ["BTC/USD"])[0] or "BTC/USD").strip().upper()
            interval = (qs.get("interval", ["1m"])[0] or "1m").strip().lower()
            limit = max(1, min(5000, int(qs.get("limit", ["1500"])[0] or 1500)))
            tf_sec_map = {
                "1m": 60, "3m": 180, "5m": 300, "15m": 900,
                "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "1d": 86400,
            }
            bucket_sec = tf_sec_map.get(interval, 60)
            raw_limit = min(150000, limit * max(1, bucket_sec // 60) + 60)
            rdb = get_read_db()
            rows = rdb.execute(
                "SELECT time_sec, open, high, low, close, volume FROM candles_1m "
                "WHERE symbol = ? ORDER BY time_sec DESC LIMIT ?",
                (sym, raw_limit),
            ).fetchall()
            rows.reverse()
            if bucket_sec <= 60:
                candles = [
                    {
                        "time": int(r[0]),
                        "open": float(r[1]),
                        "high": float(r[2]),
                        "low": float(r[3]),
                        "close": float(r[4]),
                        "volume": float(r[5]),
                    }
                    for r in rows[-limit:]
                ]
            else:
                agg: list[dict[str, Any]] = []
                cur_b: int | None = None
                for t_s, o, h, l, c, v in rows:
                    b = (int(t_s) // bucket_sec) * bucket_sec
                    if b != cur_b:
                        agg.append({"time": b, "open": o, "high": h, "low": l, "close": c, "volume": v})
                        cur_b = b
                    else:
                        last = agg[-1]
                        if h > last["high"]:
                            last["high"] = h
                        if l < last["low"]:
                            last["low"] = l
                        last["close"] = c
                        last["volume"] += v
                candles = agg[-limit:]
            self._send_json(200, {"symbol": sym, "interval": interval, "count": len(candles), "candles": candles})
            return

        if parsed.path == "/api/alerts":
            with DB_LOCK:
                rows = DB.execute(
                    "SELECT id, symbol, name, operator, target_price, trigger_mode, status, message, last_triggered_at "
                    "FROM alerts ORDER BY symbol, target_price"
                ).fetchall()
            alerts = [
                {
                    "id": r[0],
                    "symbol": r[1],
                    "name": r[2],
                    "operator": r[3],
                    "target_price": r[4],
                    "trigger_mode": r[5],
                    "status": r[6],
                    "message": r[7],
                    "last_triggered_at": r[8],
                }
                for r in rows
            ]
            self._send_json(200, {"alerts": alerts})
            return

        if parsed.path == "/api/alerts/log":
            limit = max(1, min(200, int(qs.get("limit", ["50"])[0] or 50)))
            with DB_LOCK:
                rows = DB.execute(
                    "SELECT alert_id, symbol, name, operator, target_price, trigger_price, triggered_at, discord_status "
                    "FROM alert_logs ORDER BY triggered_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
            logs = [
                {
                    "alert_id": r[0],
                    "symbol": r[1],
                    "name": r[2],
                    "operator": r[3],
                    "target_price": r[4],
                    "trigger_price": r[5],
                    "triggered_at": r[6],
                    "discord_status": r[7],
                }
                for r in rows
            ]
            self._send_json(200, {"logs": logs})
            return

        self._send_json(404, {"error": "not_found"})

    def do_PUT(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        try:
            body = self._read_json()
        except Exception as e:
            self._send_json(400, {"error": f"invalid_json:{e}"})
            return

        if parsed.path == "/api/config":
            if "discord_webhook_url" in body:
                url = str(body["discord_webhook_url"] or "").strip()
                if url and not url.startswith("https://discord.com/api/webhooks/") and not url.startswith("https://discordapp.com/api/webhooks/"):
                    self._send_json(400, {"error": "Discord webhook URL must start with https://discord.com/api/webhooks/"})
                    return
                set_config("discord_webhook_url", url)
            if "symbols" in body and isinstance(body["symbols"], list):
                cleaned = [str(s).strip().upper() for s in body["symbols"] if str(s).strip()]
                if cleaned:
                    set_config("symbols", json.dumps(cleaned))
            self._send_json(
                200,
                {
                    "ok": True,
                    "discord_configured": bool(get_config("discord_webhook_url", "").startswith("https://")),
                    "symbols": get_tracked_symbols(),
                },
            )
            return

        if parsed.path == "/api/alerts":
            items = body.get("alerts") if isinstance(body, dict) else body
            if not isinstance(items, list):
                self._send_json(400, {"error": "alerts must be a list"})
                return
            with DB_LOCK:
                existing_trig = {
                    r[0]: r[1]
                    for r in DB.execute("SELECT id, last_triggered_at FROM alerts").fetchall()
                }
                DB.execute("DELETE FROM alerts")
                for a in items:
                    if not isinstance(a, dict):
                        continue
                    al_id = str(a.get("id") or "")
                    sym = str(a.get("symbol") or "").strip().upper()
                    target = a.get("target_price")
                    if target is None:
                        target = a.get("price")
                    if not al_id or not sym or target is None:
                        continue
                    try:
                        target_f = float(target)
                    except (ValueError, TypeError):
                        continue
                    DB.execute(
                        "INSERT INTO alerts(id, symbol, name, operator, target_price, trigger_mode, status, message, last_triggered_at) "
                        "VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        (
                            al_id,
                            sym,
                            str(a.get("name") or f"{sym} Alert"),
                            str(a.get("operator") or "crossing"),
                            target_f,
                            str(a.get("trigger_mode") or "only_once"),
                            str(a.get("status") or "active"),
                            str(a.get("message") or ""),
                            float(existing_trig.get(al_id, 0.0) or 0.0),
                        ),
                    )
                DB.commit()
                active_count = DB.execute("SELECT COUNT(*) FROM alerts WHERE status = 'active'").fetchone()[0]
            self._send_json(200, {"ok": True, "active_alerts": active_count})
            return

        self._send_json(404, {"error": "not_found"})

    def do_POST(self) -> None:
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path == "/api/discord/test":
            try:
                body = self._read_json()
            except Exception:
                body = {}
            webhook = str(body.get("discord_webhook_url") or "").strip() or get_config("discord_webhook_url", "")
            ok, status = send_discord_embed(
                webhook,
                title="Avalon Alert Server Connected",
                description="Your 24/7 Avalon alert server on Debian is online and ready to send price alerts.",
                color=0x089981,
                fields=[
                    {"name": "Server", "value": socket.gethostname(), "inline": True},
                    {"name": "Tracked Symbols", "value": str(len(get_tracked_symbols())), "inline": True},
                ],
            )
            self._send_json(200 if ok else 400, {"ok": ok, "status": status})
            return

        self._send_json(404, {"error": "not_found"})


def main() -> None:
    for target, name in (
        (heatmap_collector_loop, "heatmap-collector"),
        (alert_watcher_loop, "alert-watcher"),
        (trade_collector_loop, "trade-collector"),
        (gex_collector_loop, "gex-collector"),
        (candle_collector_loop, "candle-collector"),
    ):
        threading.Thread(target=target, name=name, daemon=True).start()

    server = ThreadingHTTPServer((HOST, PORT), AvalonNodeHandler)
    server.daemon_threads = True

    def handle_signal(_signum: int, _frame: Any) -> None:
        STOP_EVENT.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    print(f"avalon-node listening on http://{HOST}:{PORT} (db={DB_PATH})", flush=True)
    try:
        server.serve_forever(poll_interval=0.5)
    finally:
        STOP_EVENT.set()
        server.server_close()


if __name__ == "__main__":
    main()
