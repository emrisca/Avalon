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

def main() -> Nat:
  b1 : Candle = Bar{100n, 108n, 98n, 105n, 40n}
  b2 : Candle = Bar{105n, 112n, 102n, 110n, 60n}
  candle_volume(merge_candle(b1, b2))
