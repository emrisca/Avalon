import Base

# Allegedly Financial & Chart Core (Bend 2.0)
# Pure, zero-float (SV-08) integer arithmetic for candle aggregation,
# volume accounting, and Vest <-> Coinbase history stitch disjointness.

type Candle is Data:
  Bar{open: Nat, high: Nat, low: Nat, close: Nat, volume: Nat}

def nat_max(+a: Nat, +b: Nat) -> Nat:
  match a b:
    case 0n _:
      b
    case 1n+_ 0n:
      a
    case 1n+pa 1n+pb:
      1n+nat_max(pa, pb)

def nat_min(+a: Nat, +b: Nat) -> Nat:
  match a b:
    case 0n _:
      0n
    case 1n+_ 0n:
      0n
    case 1n+pa 1n+pb:
      1n+nat_min(pa, pb)

def nat_lt(a: Nat, b: Nat) -> Bool:
  match a b:
    case 0n 0n:
      False{}
    case 0n 1n+_:
      True{}
    case 1n+_ 0n:
      False{}
    case 1n+pa 1n+pb:
      nat_lt(pa, pb)

def candle_open(c: Candle) -> Nat:
  match c:
    case Bar{o, _, _, _, _}:
      o

def candle_close(c: Candle) -> Nat:
  match c:
    case Bar{_, _, _, cl, _}:
      cl

def candle_volume(c: Candle) -> Nat:
  match c:
    case Bar{_, _, _, _, v}:
      v

def merge_candle(a: Candle, b: Candle) -> Candle:
  match a b:
    case Bar{ao, ah, al, _, av} Bar{_, bh, bl, bc, bv}:
      Bar{ao, nat_max(ah, bh), nat_min(al, bl), bc, Nat.add(av, bv)}

def total_volume(xs: List<&2, Candle>) -> Nat:
  match xs:
    case Nil{}:
      0n
    case Con{h, t}:
      Nat.add(candle_volume(h), total_volume(t))

def candle_concat(xs: List<&2, Candle>, ys: List<&2, Candle>) -> List<&2, Candle>:
  match xs:
    case Nil{}:
      ys
    case Con{h, t}:
      Con{h, candle_concat(t, ys)}

# Vest <-> Coinbase history stitching predicate:
# Only strictly older fallback bars (bar_time < boundary_time) may be prepended.
def stitch_keep_fallback(bar_time: Nat, boundary_time: Nat) -> Bool:
  nat_lt(bar_time, boundary_time)

def bool_not(b: Bool) -> Bool:
  match b:
    case True{}:
      False{}
    case False{}:
      True{}

def nat_ge(a: Nat, b: Nat) -> Bool:
  bool_not(nat_lt(a, b))

def nat_gt_zero(a: Nat) -> Bool:
  match a:
    case 0n:
      False{}
    case 1n+_:
      True{}

def bool_and(a: Bool, b: Bool) -> Bool:
  match a:
    case True{}:
      b
    case False{}:
      False{}

# Footprint Pro diagonal imbalance rule (zero-float integer multiplication):
# Qualifies iff dominant > 0 and dominant >= opposite * ratio.
def imbalance_qualifies(dominant: Nat, opposite: Nat, ratio: Nat) -> Bool:
  match dominant:
    case 0n:
      False{}
    case 1n+p:
      nat_ge(1n+p, Nat.mul(opposite, ratio))

# Stacked imbalance zone rule: consecutive diagonal run >= min_stack.
def stacked_imbalance_qualifies(run_len: Nat, min_stack: Nat) -> Bool:
  nat_ge(run_len, min_stack)

# Unfinished auction rule: both bid and ask volume strictly > 0 at bar extreme.
def unfinished_auction_at_extreme(bid_vol: Nat, ask_vol: Nat) -> Bool:
  bool_and(nat_gt_zero(bid_vol), nat_gt_zero(ask_vol))

# Trade Bubble / Live Tape VWAP sweep merge predicate:
# Merge iff next_ms >= prev_ms and (next_ms - prev_ms) <= window_ms.
def nat_sub_le(a: Nat, b: Nat, limit: Nat) -> Bool:
  match a b:
    case 0n 0n:
      True{}
    case 0n 1n+_:
      False{}
    case 1n+pa 0n:
      nat_ge(limit, 1n+pa)
    case 1n+pa 1n+pb:
      nat_sub_le(pa, pb, limit)

def sweep_within_window(prev_ms: Nat, next_ms: Nat, window_ms: Nat) -> Bool:
  nat_sub_le(next_ms, prev_ms, window_ms)

def main() -> Nat:
  b1 : Candle = Bar{100n, 108n, 98n, 105n, 40n}
  b2 : Candle = Bar{105n, 112n, 102n, 110n, 60n}
  candle_volume(merge_candle(b1, b2))
