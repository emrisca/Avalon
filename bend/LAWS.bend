import Base
import ./allegedly_core.bend as Core

# Formal specification laws for Allegedly's zero-float financial & chart core.
# Verified by `bend bend/PROOF.bend --verdict` (Bend2 + Lean-proven kernel).

# 1. Merging two candles preserves the exact opening price of the first candle.
law merge_open_preserved:
  for a: Core.Candle
  for b: Core.Candle
  {Core.candle_open(Core.merge_candle(a, b)) == Core.candle_open(a) : Nat}

# 2. Merging two candles preserves the exact closing price of the second candle.
law merge_close_preserved:
  for a: Core.Candle
  for b: Core.Candle
  {Core.candle_close(Core.merge_candle(a, b)) == Core.candle_close(b) : Nat}

# 3. Merging two candles conserves exact integer volume (zero-float SV-08).
law merge_volume_conserved:
  for a: Core.Candle
  for b: Core.Candle
  {Core.candle_volume(Core.merge_candle(a, b)) == Nat.add(Core.candle_volume(a), Core.candle_volume(b)) : Nat}

# 4. Total volume across concatenated candle slices equals the sum of slice volumes.
law total_volume_concat:
  for +xs: List<&2, Core.Candle>
  for +ys: List<&2, Core.Candle>
  {Core.total_volume(Core.candle_concat(xs, ys)) == Nat.add(Core.total_volume(xs), Core.total_volume(ys)) : Nat}

# 5. Vest <-> Coinbase history stitching never overwrites Vest's boundary candle.
law stitch_excludes_boundary:
  for t: Nat
  {Core.stitch_keep_fallback(t, t) == False{} : Bool}
