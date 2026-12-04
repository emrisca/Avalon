function word_to_u32(w) {
  let x = 0;
  for (let i = 0; w.$ === "WCon"; i++) {
    x |= Number(w.head) << i;
    w = w.tail;
  }
  return x >>> 0;
}

function u32_to_word(x) {
  let w = {$: "WNil"};
  for (let i = 31; i >= 0; i--) {
    w = {$: "WCon", head: ((x >>> i) & 1) === 1, tail: w};
  }
  return w;
}

function cmp_new(a, b) {
  return {$: a < b ? "LT" : a === b ? "EQ" : "GT"};
}

function tup_new(a, b) {
  return {$: "Tuple", fst: a, snd: b};
}

function nat_divmod(a, b) {
  return tup_new(b && Math.trunc(a / b), b ? a % b : a);
}

function nat_chk(n) {
  if (n > 281474976710655) {
    throw "bend: a Nat past the largest immediate 2^48-1";
  }
  return n;
}

function nat_in(n) {
  if (!Number.isInteger(n) || n < 0 || n > 2 ** 53) {
    throw "bend: expected a Nat host number: an integer from 0 to 2^53";
  }
  return n;
}

function f32_show(x) {
  let s = "nan";
  for (let p = 1; x === x && p <= 9 && f32_round(s) !== x; p += 1) {
    s = String(Number(x.toExponential(p - 1)));
  }
  return (Object.is(x, -0) ? "-0" : s).replace("Infinity", "inf");
}

function f32_bits(x) {
  return new Uint32Array(new Float32Array([x]).buffer)[0];
}

function f32_from_bits(u) {
  return new Float32Array(new Uint32Array([u]).buffer)[0];
}

function f32_read(s) {
  const re = /^[\t\n\v\f\r ]*[+-]?((\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?|inf(inity)?|nan)$/i;
  return re.test(s) ? {$: "Some", value: f32_round(
    s.replace(/inf\w*/i, "Infinity"))} : {$: "None"};
}

const f32_round = function f32_round(s) {
  const d = Number(s);
  const a = Math.abs(d);
  const f = Math.fround(a);
  const g = 2 * a - Math.min(f, 2 ** 128);
  if (g === f || Math.fround(g) !== g || g === Infinity) {
    return Math.sign(d) * f;
  }
  let k = 0;
  while (a * 2 ** k % 1 !== 0) {
    k += 1;
  }
  const [, i, r, e] = /(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(s);
  const n = Number(e ?? 0) - r.length;
  const x = BigInt(i + r) * 2n ** BigInt(k) * 10n ** BigInt(Math.max(n, 0));
  const y = BigInt(a * 2 ** k) * 10n ** BigInt(Math.max(-n, 0));
  return Math.sign(d) * (x === y || x > y !== g > f ? f : g);
};

const char_new = function char_new(c) {
  return c < 55296 || c >= 57344 && c <= 1114111 ? String.fromCodePoint(c) : String.fromCharCode(56320, c >>> 22, c >>> 11 & 2047, c & 2047);
};

function char_len(s, at = 0) {
  return s[at] === "\uDC00" ? 4 : s.codePointAt(at) > 0xFFFF ? 2 : 1;
}

function char_code(s) {
  return s.length < 4 ? s.codePointAt(0)
    : (s.charCodeAt(1) << 22 | s.charCodeAt(2) << 11 | s.charCodeAt(3)) >>> 0;
}

function string_contains(s, p) {
  // A match starts at a Char, not inside a packed U32 code.
  for (let at = 0; at <= s.length; at += char_len(s, at)) {
    if (s.startsWith(p, at)) {
      return true;
    }
  }
  return false;
}

function str_out(s) {
  return s.replace(/\uDC00[^]{3}/gu, "\uFFFD");
}

function str_in(s) {
  return s.replace(/\p{Cs}/gu, "\uFFFD");
}

// Array
// =====

function array_new(d, v, lgs) {
  if (d > 31 - lgs) {
    throw "bend: an array past the deepest block class 31 (depth + log2 words per cell)";
  }
  return Array(2 ** d).fill(v);
}

function array_node(a, b) {
  if (a.length !== b.length) {
    throw "bend: runtime fail-stop";
  }
  return a.concat(b);
}

function array_rmw(a, i, f) {
  const old = a[i %= a.length];
  a[i] = f(old);
  return tup_new(a, old);
}

// Run
// ===

function run_tail(f, x) {
  return {$: "$JMP", f: f.j?.f === f ? f.j : f, x};
}

function run_clo(j) {
  const f = (x) => run_loop(j(x));
  f.j = j;
  j.f = f;
  return f;
}

function run_loop(r) {
  while (r !== null && typeof r === "object" && r.$ === "$JMP") {
    r = r.f(r.x);
  }
  return r;
}

function run_lib(f, n) {
  return (...a) => a.length < n ? run_lib((...b) => f(...a, ...b), n - a.length)
    : run_loop(f(...a));
}

// Effect
// ======

const $0eff = Object.create(null);
const io_file_append = new Set();

function io_eff(k, run) {
  if (arguments.length > 2) {
    throw new Error("bend: " + k + " takes no need: an effect that waits parks itself");
  }
  if (k in $0eff) {
    throw new Error("bend: two effects register " + k);
  }
  $0eff[k] = run;
}
// Program
// =======

function $nat_max(_a_0, _b_0) {
  if (_a_0 == 0) {
    return _b_0;
  } else {
    const __0 = (_a_0 - 1);
    if (_b_0 == 0) {
      return _a_0;
    } else {
      const _pb_0 = (_b_0 - 1);
      return nat_chk($$nat_max(__0, _pb_0) + 1);
    }
  }
}

function $nat_min(_a_0, _b_0) {
  if (_a_0 == 0) {
    return 0;
  } else {
    const __0 = (_a_0 - 1);
    if (_b_0 == 0) {
      return 0;
    } else {
      const _pb_0 = (_b_0 - 1);
      return nat_chk($$nat_min(__0, _pb_0) + 1);
    }
  }
}

function $nat_lt($0, $1) {
  for (;;) {
    {
      const _a_0 = $0;
      const _b_0 = $1;
      if (_a_0 == 0) {
        if (_b_0 == 0) {
          return false;
        } else {
          return true;
        }
      } else {
        const __0 = (_a_0 - 1);
        if (_b_0 == 0) {
          return false;
        } else {
          const _pb_0 = (_b_0 - 1);
          $0 = __0;
          $1 = _pb_0;
          continue;
        }
      }
    }
  }
}

function $candle_open(_c_0) {
  const _o_0 = _c_0["open"];
  return _o_0;
}

function $candle_close(_c_0) {
  const _cl_0 = _c_0["close"];
  return _cl_0;
}

function $candle_volume(_c_0) {
  const _v_0 = _c_0["volume"];
  return _v_0;
}

function $merge_candle(_a_0, _b_0) {
  const _ao_0 = _a_0["open"];
  const _ah_0 = _a_0["high"];
  const _al_0 = _a_0["low"];
  const _av_0 = _a_0["volume"];
  const _bh_0 = _b_0["high"];
  const _bl_0 = _b_0["low"];
  const _bc_0 = _b_0["close"];
  const _bv_0 = _b_0["volume"];
  return {$: "Bar", "open": _ao_0, "high": $$nat_max(_ah_0, _bh_0), "low": $$nat_min(_al_0, _bl_0), "close": _bc_0, "volume": nat_chk(_av_0 + _bv_0)};
}

function $total_volume(_xs_0) {
  if (_xs_0.$ === "Nil") {
    return 0;
  } else {
    const _h_0 = _xs_0["head"];
    const _t_0 = _xs_0["tail"];
    const _x_0 = $$candle_volume(_h_0);
    const _x_1 = $$total_volume(_t_0);
    return nat_chk(_x_0 + _x_1);
  }
}

function $candle_concat(_xs_0, _ys_0) {
  if (_xs_0.$ === "Nil") {
    return _ys_0;
  } else {
    const _h_0 = _xs_0["head"];
    const _t_0 = _xs_0["tail"];
    return {$: "Con", "head": _h_0, "tail": $$candle_concat(_t_0, _ys_0)};
  }
}

function $stitch_keep_fallback(_bar_time_0, _boundary_time_0) {
  return $nat_lt(_bar_time_0, _boundary_time_0);
}

function $bool_not(_b_0) {
  if (_b_0) {
    return false;
  } else {
    return true;
  }
}

function $nat_ge(_a_0, _b_0) {
  return $bool_not($$nat_lt(_a_0, _b_0));
}

function $nat_gt_zero(_a_0) {
  if (_a_0 == 0) {
    return false;
  } else {
    return true;
  }
}

function $bool_and(_a_0, _b_0) {
  if (_a_0) {
    return _b_0;
  } else {
    return false;
  }
}

function $imbalance_qualifies(_dominant_0, _opposite_0, _ratio_0) {
  if (_dominant_0 == 0) {
    return false;
  } else {
    return $nat_ge(_dominant_0, nat_chk(_opposite_0 * _ratio_0));
  }
}

function $stacked_imbalance_qualifies(_run_len_0, _min_stack_0) {
  return $nat_ge(_run_len_0, _min_stack_0);
}

function $unfinished_auction_at_extreme(_bid_vol_0, _ask_vol_0) {
  return $bool_and($$nat_gt_zero(_bid_vol_0), $$nat_gt_zero(_ask_vol_0));
}

function $nat_sub_le($0, $1, $2) {
  for (;;) {
    {
      const _a_0 = $0;
      const _b_0 = $1;
      const _limit_0 = $2;
      if (_a_0 == 0) {
        if (_b_0 == 0) {
          return true;
        } else {
          return false;
        }
      } else {
        const _pa_0 = (_a_0 - 1);
        if (_b_0 == 0) {
          return $nat_ge(_limit_0, _a_0);
        } else {
          const _pb_0 = (_b_0 - 1);
          $0 = _pa_0;
          $1 = _pb_0;
          $2 = _limit_0;
          continue;
        }
      }
    }
  }
}

function $sweep_within_window(_prev_ms_0, _next_ms_0, _window_ms_0) {
  return $nat_sub_le(_next_ms_0, _prev_ms_0, _window_ms_0);
}

function $main() {
  const _b1_0 = {$: "Bar", "open": 100, "high": 108, "low": 98, "close": 105, "volume": 40};
  const _b2_0 = {$: "Bar", "open": 105, "high": 112, "low": 102, "close": 110, "volume": 60};
  return $candle_volume($$merge_candle(_b1_0, _b2_0));
}

const $$nat_max = $nat_max;
const $$nat_min = $nat_min;
const $$candle_volume = $candle_volume;
const $$total_volume = $total_volume;
const $$candle_concat = $candle_concat;
const $$nat_lt = $nat_lt;
const $$nat_gt_zero = $nat_gt_zero;
const $$merge_candle = $merge_candle;export default {
  "nat_max": run_lib((a0,a1) => run_loop($nat_max(nat_in(a0),nat_in(a1))), 2),
  "nat_min": run_lib((a0,a1) => run_loop($nat_min(nat_in(a0),nat_in(a1))), 2),
  "nat_lt": run_lib((a0,a1) => run_loop($nat_lt(nat_in(a0),nat_in(a1))), 2),
  "candle_open": run_lib((a0) => run_loop($candle_open(a0)), 1),
  "candle_close": run_lib((a0) => run_loop($candle_close(a0)), 1),
  "candle_volume": run_lib((a0) => run_loop($candle_volume(a0)), 1),
  "merge_candle": run_lib((a0,a1) => run_loop($merge_candle(a0,a1)), 2),
  "total_volume": run_lib((a0) => run_loop($total_volume(a0)), 1),
  "candle_concat": run_lib((a0,a1) => run_loop($candle_concat(a0,a1)), 2),
  "stitch_keep_fallback": run_lib((a0,a1) => run_loop($stitch_keep_fallback(nat_in(a0),nat_in(a1))), 2),
  "bool_not": run_lib((a0) => run_loop($bool_not(a0)), 1),
  "nat_ge": run_lib((a0,a1) => run_loop($nat_ge(nat_in(a0),nat_in(a1))), 2),
  "nat_gt_zero": run_lib((a0) => run_loop($nat_gt_zero(nat_in(a0))), 1),
  "bool_and": run_lib((a0,a1) => run_loop($bool_and(a0,a1)), 2),
  "imbalance_qualifies": run_lib((a0,a1,a2) => run_loop($imbalance_qualifies(nat_in(a0),nat_in(a1),nat_in(a2))), 3),
  "stacked_imbalance_qualifies": run_lib((a0,a1) => run_loop($stacked_imbalance_qualifies(nat_in(a0),nat_in(a1))), 2),
  "unfinished_auction_at_extreme": run_lib((a0,a1) => run_loop($unfinished_auction_at_extreme(nat_in(a0),nat_in(a1))), 2),
  "nat_sub_le": run_lib((a0,a1,a2) => run_loop($nat_sub_le(nat_in(a0),nat_in(a1),nat_in(a2))), 3),
  "sweep_within_window": run_lib((a0,a1,a2) => run_loop($sweep_within_window(nat_in(a0),nat_in(a1),nat_in(a2))), 3),
  "main": run_lib(() => run_loop($main()), 0),
};
