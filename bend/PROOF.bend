import Base
import ./allegedly_core.bend as Core
import ./LAWS.bend as Laws

def nat_add_assoc(a: Nat, b: Nat, c: Nat) -> {Nat.add(Nat.add(a, b), c) == Nat.add(a, Nat.add(b, c)) : Nat}:
  match a:
    case 0n:
      {==}
    case 1n+p:
      %nat_add_assoc(p, b, c) : {1n+Nat.add(Nat.add(p, b), c) == 1n+_ : Nat}
      {==}

def Laws.merge_open_preserved(a, b):
  match a b:
    case Core.Bar{_, _, _, _, _} Core.Bar{_, _, _, _, _}:
      {==}

def Laws.merge_close_preserved(a, b):
  match a b:
    case Core.Bar{_, _, _, _, _} Core.Bar{_, _, _, _, _}:
      {==}

def Laws.merge_volume_conserved(a, b):
  match a b:
    case Core.Bar{_, _, _, _, _} Core.Bar{_, _, _, _, _}:
      {==}

def Laws.total_volume_concat(xs, ys):
  match xs:
    case Nil{}:
      {==}
    case Con{h, t}:
      %Equal.sym(Nat, Core.total_volume(Core.candle_concat(t, ys)), Nat.add(Core.total_volume(t), Core.total_volume(ys)), Laws.total_volume_concat(t, ys)) : {Nat.add(Core.candle_volume(h), _) == Nat.add(Nat.add(Core.candle_volume(h), Core.total_volume(t)), Core.total_volume(ys)) : Nat}
      %Equal.sym(Nat, Nat.add(Nat.add(Core.candle_volume(h), Core.total_volume(t)), Core.total_volume(ys)), Nat.add(Core.candle_volume(h), Nat.add(Core.total_volume(t), Core.total_volume(ys))), nat_add_assoc(Core.candle_volume(h), Core.total_volume(t), Core.total_volume(ys))) : {Nat.add(Core.candle_volume(h), Nat.add(Core.total_volume(t), Core.total_volume(ys))) == _ : Nat}
      {==}

def Laws.stitch_excludes_boundary(t):
  match t:
    case 0n:
      {==}
    case 1n+p:
      Laws.stitch_excludes_boundary(p)
