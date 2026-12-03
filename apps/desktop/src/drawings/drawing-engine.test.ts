import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_FAVORITE_TOOLS,
  DRAWING_SLOTS,
  DrawingEngine,
  freehandHandles,
  getInitialDrawingSettings,
  hitTestDrawing,
  rectangleHandles,
  resizeRectangle,
  resizePosition,
  positionHandles,
  computeRulerMetrics,
  snapPriceToCandleZone,
  snapTickToCandleZone,
  snapTickToMagnet,
  type PlacedDrawingKind,
} from "./drawing-engine";
import { drawDrawingHandles, drawVectorDrawing } from "./render-drawings";

describe("Clean-room Drawing Engine (E06 / SV-17)", () => {
  it("reuses the latest settings per drawing tool without copying object state", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    try {
      const engine = new DrawingEngine();
      const anchors = [{ timeSec: 10, priceTick: 100n }, { timeSec: 20, priceTick: 120n }];
      const first = engine.add("box_zone", "BTC/USD", anchors);
      engine.update(first.id, { color: "#ff0000", fillColor: "#cc0000", fillOpacity: 0.4, lineWidth: 3, lineStyle: "dotted" });
      engine.update(first.id, { hidden: true, locked: true, groupId: "folder" });
      const next = new DrawingEngine().add("box_zone", "ETH/USD", anchors);
      expect(getInitialDrawingSettings("box_zone")).toMatchObject({
        color: next.color, fillColor: next.fillColor, fillOpacity: next.fillOpacity,
        lineWidth: next.lineWidth, lineStyle: next.lineStyle,
      });
      expect(next).toMatchObject({ color: "#ff0000", fillOpacity: 0.4, lineWidth: 3, symbol: "ETH/USD" });
      expect(next.hidden).toBeUndefined();
      expect(next.locked).toBeUndefined();
      expect(next.groupId).toBeUndefined();
      expect(engine.add("trendline", "BTC/USD", anchors).color).not.toBe("#ff0000");
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("supports all 6 v0.1 tools, Undo/Redo stack, and exact BigInt .atanalysis.toml round-trip", () => {
    const engine = new DrawingEngine();
    const kinds: PlacedDrawingKind[] = [
      "trendline",
      "horizontal_ray",
      "fib_retracement",
      "box_zone",
      "price_range",
      "anchored_vwap",
    ];

    for (let i = 0; i < kinds.length; i++) {
      engine.add(kinds[i], "BTC/USD", [
        { timeSec: 1_732_500_000 + i * 60, priceTick: 190_000n + BigInt(i) },
        { timeSec: 1_732_500_600 + i * 60, priceTick: 190_050n + BigInt(i) },
      ]);
    }
    expect(engine.list("BTC/USD")).toHaveLength(6);
    expect(engine.canUndo()).toBe(true);

    expect(engine.undo()).toBe(true);
    expect(engine.list("BTC/USD")).toHaveLength(5);
    expect(engine.canRedo()).toBe(true);

    expect(engine.redo()).toBe(true);
    expect(engine.list("BTC/USD")).toHaveLength(6);

    const toml = engine.toAtAnalysisToml();
    expect(toml).toContain('schema_version = "allegedly.analysis.v1"');
    expect(toml).toContain('price_tick = "190000"');

    const restored = new DrawingEngine();
    const loadedCount = restored.loadFromAtAnalysisToml(toml);
    expect(loadedCount).toBe(6);
    expect(restored.list("BTC/USD")[0].anchors[0].priceTick).toBe(190_000n);
  });

  it("scopes clear(symbol) on redo, preserves monotonic IDs after reload, and round-trips escaped TOML strings (RTSD-17)", () => {
    const engine = new DrawingEngine();
    const btc = engine.add(
      "trendline",
      "BTC/USD",
      [
        { timeSec: 100, priceTick: 190_000n },
        { timeSec: 200, priceTick: 190_100n },
      ],
      "#38bdf8",
      'Breakout "A" \\ line\n2',
    );
    const eth = engine.add("horizontal_ray", "ETH/USD", [
      { timeSec: 100, priceTick: 35_000n },
    ]);
    expect(btc.id).toBe("drw-1");
    expect(eth.id).toBe("drw-2");

    // Clear only BTC/USD, undo, then redo — ETH/USD must survive redo!
    engine.clear("BTC/USD");
    expect(engine.list("BTC/USD")).toHaveLength(0);
    expect(engine.list("ETH/USD")).toHaveLength(1);

    expect(engine.undo()).toBe(true);
    expect(engine.list("BTC/USD")).toHaveLength(1);
    expect(engine.list("ETH/USD")).toHaveLength(1);

    expect(engine.redo()).toBe(true);
    expect(engine.list("BTC/USD")).toHaveLength(0);
    expect(engine.list("ETH/USD")).toHaveLength(1);

    // Undo so both exist, check TOML escape round-trip, then remove drw-1 & reload
    expect(engine.undo()).toBe(true);
    const tomlWithEscapes = engine.toAtAnalysisToml();
    const loaded = new DrawingEngine();
    expect(loaded.loadFromAtAnalysisToml(tomlWithEscapes)).toBe(2);
    expect(loaded.list("BTC/USD")[0].label).toBe('Breakout "A" \\ line\n2');

    engine.remove("drw-1");
    const sparseToml = engine.toAtAnalysisToml();
    const sparseLoaded = new DrawingEngine();
    expect(sparseLoaded.loadFromAtAnalysisToml(sparseToml)).toBe(1);
    const next = sparseLoaded.add("horizontal_ray", "SOL/USD", [{ timeSec: 300, priceTick: 18500n }]);
    expect(next.id).toBe("drw-3");
  });

  it("performs exact SV-17 integer magnet snap to TPO POC/VAH/VAL and bar OHLC", () => {
    const snap = snapTickToMagnet(
      190_003n,
      [
        { priceTick: 190_000n, source: "tpo_poc" },
        { priceTick: 190_020n, source: "tpo_vah" },
      ],
      5n,
    );
    expect(snap.snappedTick).toBe(190_000n);
    expect(snap.target?.source).toBe("tpo_poc");

    const miss = snapTickToMagnet(190_100n, [{ priceTick: 190_000n, source: "tpo_poc" }], 5n);
    expect(miss.snappedTick).toBe(190_100n);
    expect(miss.target).toBeNull();
  });

  it("snaps candle magnet by wick/body zone instead of close-only", () => {
    // Bullish candle: open=100, close=104 (bodyTop=104, bodyBottom=100), high=108, low=96
    const bull = { open: 100, high: 108, low: 96, close: 104 };
    expect(snapPriceToCandleZone(112, bull)).toBe(108); // above wick -> top of wick
    expect(snapPriceToCandleZone(108, bull)).toBe(108); // at wick top -> top of wick
    expect(snapPriceToCandleZone(107.9, bull)).toBe(104); // between wick top & body top -> body top
    expect(snapPriceToCandleZone(104.1, bull)).toBe(104); // just above body top -> body top
    expect(snapPriceToCandleZone(103, bull)).toBe(104); // upper half of body -> body top
    expect(snapPriceToCandleZone(101, bull)).toBe(100); // lower half of body -> body bottom
    expect(snapPriceToCandleZone(99.9, bull)).toBe(100); // between body bottom & wick low -> body bottom
    expect(snapPriceToCandleZone(96.1, bull)).toBe(100); // just above wick low -> body bottom
    expect(snapPriceToCandleZone(96, bull)).toBe(96); // at wick low -> bottom of wick
    expect(snapPriceToCandleZone(90, bull)).toBe(96); // below wick -> bottom of wick

    // Bearish candle: open=104 (bodyTop), close=100 (bodyBottom), high=108, low=96
    const bear = { open: 104, high: 108, low: 96, close: 100 };
    expect(snapPriceToCandleZone(110, bear)).toBe(108); // above wick -> high
    expect(snapPriceToCandleZone(107.5, bear)).toBe(104); // between wick & body top -> open (body top)
    expect(snapPriceToCandleZone(96.5, bear)).toBe(100); // between wick & body bottom -> close (body bottom)
    expect(snapPriceToCandleZone(92, bear)).toBe(96); // below wick -> low

    // Exact integer tick variant
    const ticks = { openTick: 400n, highTick: 432n, lowTick: 384n, closeTick: 416n };
    expect(snapTickToCandleZone(440n, ticks)).toBe(432n);
    expect(snapTickToCandleZone(431n, ticks)).toBe(416n);
    expect(snapTickToCandleZone(385n, ticks)).toBe(400n);
    expect(snapTickToCandleZone(380n, ticks)).toBe(384n);
  });

  it("computes exact BigInt ruler metrics (delta, %, ticks, bars, duration, cumulative volume)", () => {
    const start = { timeSec: 1_700_000_000, priceTick: 29_394n }; // 7348.50 at $0.25 tick
    const end = { timeSec: 1_700_000_000 + 29 * 86400, priceTick: 28_427n }; // -967 ticks (-241.75)
    const bars = Array.from({ length: 20 }, (_, i) => ({
      timeSec: 1_700_000_000 + Math.round((i * 29 * 86400) / 19),
      volume: 3_870_500_000,
    }));
    const metrics = computeRulerMetrics({
      start,
      end,
      tickSizeE9: 250_000_000n,
      bars,
    });
    expect(metrics.deltaTicks).toBe(-967n);
    expect(metrics.deltaPrice).toBeCloseTo(-241.75, 2);
    expect(metrics.pctChange).toBeCloseTo(-3.29, 2);
    expect(metrics.barCount).toBe(20);
    expect(metrics.durationLabel).toBe("29d");
    expect(metrics.volumeLabel).toBe("77.41 B");
    expect(metrics.isNegative).toBe(true);
  });

  it("exposes all 7 categorized sidebar slots, 11 default favorites, and TOML round-trip for new tools", () => {
    expect(DRAWING_SLOTS).toHaveLength(7);
    expect(DEFAULT_FAVORITE_TOOLS).toEqual([
      "box_zone",
      "path",
      "trendline",
      "horizontal_ray",
      "fixed_range_vp",
      "fib_retracement",
      "long_position",
      "anchored_vwap",
      "brush",
      "text",
      "anchored_vp",
    ]);

    const engine = new DrawingEngine();
    engine.add("long_position", "ES1!", [
      { timeSec: 1000, priceTick: 28_000n },
      { timeSec: 2000, priceTick: 28_200n },
    ]);
    engine.add("fixed_range_vp", "ES1!", [
      { timeSec: 1000, priceTick: 28_000n },
      { timeSec: 3000, priceTick: 28_300n },
    ]);
    engine.add("icon_stamp", "ES1!", [{ timeSec: 1500, priceTick: 28_100n }], "#e6e8ee", "🎯");

    const reloaded = new DrawingEngine();
    expect(reloaded.loadFromAtAnalysisToml(engine.toAtAnalysisToml())).toBe(3);
    expect(reloaded.list("ES1!")[2].label).toBe("🎯");
  });

  it("supports style/text/coordinate updates with undo/redo, TOML round-trip, and hitTestDrawing", () => {
    const engine = new DrawingEngine();
    const trend = engine.add("trendline", "BTC/USD", [
      { timeSec: 1000, priceTick: 100n },
      { timeSec: 2000, priceTick: 200n },
    ]);

    const updated = engine.update(trend.id, {
      color: "#f23645",
      lineWidth: 3,
      lineStyle: "dashed",
      extendRight: true,
      label: "Resistance",
      fontSize: 14,
      textColor: "#ffffff",
      locked: true,
    });
    expect(updated?.color).toBe("#f23645");
    expect(updated?.lineWidth).toBe(3);
    expect(updated?.lineStyle).toBe("dashed");
    expect(updated?.extendRight).toBe(true);
    expect(updated?.locked).toBe(true);

    // TOML round-trip preserves custom style metadata
    const reloaded = new DrawingEngine();
    expect(reloaded.loadFromAtAnalysisToml(engine.toAtAnalysisToml())).toBe(1);
    const rt = reloaded.list("BTC/USD")[0];
    expect(rt.lineWidth).toBe(3);
    expect(rt.lineStyle).toBe("dashed");
    expect(rt.extendRight).toBe(true);
    expect(rt.fontSize).toBe(14);
    expect(rt.textColor).toBe("#ffffff");
    expect(rt.locked).toBe(true);

    // Undo restores previous style cleanly
    expect(engine.undo()).toBe(true);
    expect(engine.getById(trend.id)?.lineStyle).toBeUndefined();
    expect(engine.redo()).toBe(true);
    expect(engine.getById(trend.id)?.lineStyle).toBe("dashed");

    // Hit-test anchor vs body vs empty canvas
    const toPixel = (a: { timeSec: number; priceTick: bigint }) => ({
      x: (a.timeSec - 1000) / 10, // 0..100
      y: Number(a.priceTick), // 100..200
    });
    const hitAnchor = hitTestDrawing(engine.list("BTC/USD"), 2, 101, toPixel, 400, 400);
    expect(hitAnchor?.hitKind).toBe("anchor");
    expect(hitAnchor?.anchorIndex).toBe(0);

    const hitBody = hitTestDrawing(engine.list("BTC/USD"), 50, 150, toPixel, 400, 400);
    expect(hitBody?.hitKind).toBe("body");

    const miss = hitTestDrawing(engine.list("BTC/USD"), 50, 20, toPixel, 400, 400);
    expect(miss).toBeNull();
  });

  it("selects and deletes anchored_vp when clicking its right-side histogram band or anchor line", () => {
    const engine = new DrawingEngine();
    const vp = engine.add("anchored_vp", "BTC/USD", [{ timeSec: 1_700_000_000, priceTick: 9500000n }]);
    expect(vp.vpConfig?.placement).toBe("right");
    expect(vp.vpConfig?.extendRight).toBe(true);
    // Click inside right-side histogram band near canvas right edge (w = 900)
    const hitRight = hitTestDrawing(
      engine.list("BTC/USD"),
      820,
      300,
      () => ({ x: 40, y: 100 }),
      900,
      600,
    );
    expect(hitRight?.drawing.id).toBe(vp.id);
    // Click on anchor line also selects
    const hitAnchor = hitTestDrawing(
      engine.list("BTC/USD"),
      40,
      300,
      () => ({ x: 40, y: 100 }),
      900,
      600,
    );
    expect(hitAnchor?.drawing.id).toBe(vp.id);
    expect(engine.remove(vp.id)).toBe(true);
    expect(engine.list("BTC/USD")).toHaveLength(0);
  });
});

it("resizes all rectangle handles while preserving the opposite sides", () => {
  const engine = new DrawingEngine();
  const anchors = [{ timeSec: 100, priceTick: 200n }, { timeSec: 340, priceTick: 80n }];
  engine.add("box_zone", "BTC/USD", anchors);
  const toPixel = (anchor: (typeof anchors)[number]) => ({ x: anchor.timeSec, y: 240 - Number(anchor.priceTick) });
  const handles = rectangleHandles(toPixel(anchors[0]), toPixel(anchors[1]));
  expect(new Set(handles.map(({ x, y }) => `${x}:${y}`)).size).toBe(8);
  for (const handle of handles) {
    const hit = hitTestDrawing(engine.list("BTC/USD"), handle.x, handle.y, toPixel, 500, 500);
    expect(hit?.rectangleHandle).toEqual(handle);
    const resized = resizeRectangle(anchors, hit!.rectangleHandle!, { timeSec: 400, priceTick: 50n });
    for (const [index, anchor] of anchors.entries()) {
      expect(resized[index]).toEqual({
        timeSec: index === handle.timeAnchor ? 400 : anchor.timeSec,
        priceTick: index === handle.priceAnchor ? 50n : anchor.priceTick,
      });
    }
  }
});

it("edits a legacy short position through all six projected handles using exact ticks", () => {
  const engine = new DrawingEngine();
  const entry = 9_007_199_254_740_993n;
  const drawing = engine.add("short_position", "ES", [
    { timeSec: 10, priceTick: entry }, { timeSec: 20, priceTick: entry + 20n },
  ]);
  const handles = positionHandles(drawing.kind, drawing.anchors, drawing);
  expect(handles).toHaveLength(6);
  for (const h of handles) {
    const project = (a: typeof drawing.anchors[number]) => ({ x: a.timeSec * 10, y: Number(a.priceTick - entry) * 2 });
    const { x, y } = project(h);
    expect(hitTestDrawing([drawing], x, y, project, 300, 200)?.positionHandle).toMatchObject(h);
  }
  const flip = resizePosition(drawing, { side: "stop", timeAnchor: 0 }, { timeSec: 8, priceTick: entry - 5n });
  expect(flip).toMatchObject({ kind: "long_position", rrRatio: 4, position: { stopTicks: "5" } });
  expect(flip.anchors[1].priceTick).toBe(entry + 20n);
  engine.update(drawing.id, flip);
  expect(engine.undo()).toBe(true);
  expect(engine.getById(drawing.id)).toEqual(drawing);
  expect(engine.redo()).toBe(true);
  const reloaded = new DrawingEngine();
  reloaded.loadFromAtAnalysisToml(engine.toAtAnalysisToml());
  expect(reloaded.list("ES")[0]).toMatchObject(flip);
  const moveEntry = resizePosition({ ...drawing, ...flip }, { side: "entry", timeAnchor: 1 }, { timeSec: 25, priceTick: entry + 5n });
  expect(moveEntry.position.stopTicks).toBe("10");
  expect(moveEntry.anchors[1].priceTick).toBe(entry + 20n);
});

it("renders brush/highlighter with 0 handles unselected and at most 2 endpoint handles when selected, and hit-tests body along the stroke", () => {
  const anchors = Array.from({ length: 60 }, (_, i) => ({
    timeSec: 1000 + i * 10,
    priceTick: 500n + BigInt(Math.round(Math.sin(i / 6) * 20)),
  }));

  expect(freehandHandles(anchors)).toEqual([anchors[0], anchors[anchors.length - 1]]);

  const bridge = {
    timeToX: (timeSec: number) => (timeSec - 1000) * 0.5 + 20,
    priceToY: (price: number) => 400 - price * 0.5,
    barSpacing: 8,
    visibleTimeRange: { from: 1000, to: 1600 },
  };

  const makeMockCtx = () => {
    const roundRectCalls: Array<[number, number, number, number, number]> = [];
    const quadCalls: number[] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn((...args: number[]) => quadCalls.push(args[0])),
      stroke: vi.fn(),
      fill: vi.fn(),
      setLineDash: vi.fn(),
      roundRect: vi.fn((x: number, y: number, w: number, h: number, r: number) => {
        roundRectCalls.push([x, y, w, h, r]);
      }),
      strokeStyle: "",
      fillStyle: "",
      lineWidth: 1,
      lineCap: "butt",
      lineJoin: "miter",
      globalAlpha: 1,
    } as unknown as CanvasRenderingContext2D;
    return { ctx, roundRectCalls, quadCalls };
  };

  for (const kind of ["brush", "highlighter"] as const) {
    // Unselected (even with showHandles=true, e.g. draft preview): 0 handles
    const unselected = makeMockCtx();
    drawVectorDrawing(unselected.ctx, 800, 600, kind, anchors, "#38bdf8", 1, bridge, [], [], undefined, true, undefined, false);
    expect(unselected.roundRectCalls).toHaveLength(0);
    expect(unselected.quadCalls.length).toBeGreaterThan(0);

    // Selected: exactly 2 handles at start and end points
    const selected = makeMockCtx();
    drawDrawingHandles(selected.ctx, kind, anchors, "#38bdf8", 1, bridge, true);
    expect(selected.roundRectCalls).toHaveLength(2);
    const [startCall, endCall] = selected.roundRectCalls;
    expect(startCall[0] + startCall[2] / 2).toBeCloseTo(bridge.timeToX(anchors[0].timeSec), 5);
    expect(endCall[0] + endCall[2] / 2).toBeCloseTo(bridge.timeToX(anchors[59].timeSec), 5);
  }

  // Non-freehand tools (e.g. trendline) keep all their handles
  const trendCtx = makeMockCtx();
  drawDrawingHandles(trendCtx.ctx, "trendline", [anchors[0], anchors[59]], "#38bdf8", 1, bridge, true);
  expect(trendCtx.roundRectCalls).toHaveLength(2);

  // Hit-testing: intermediate sampled points hit "body" (whole stroke drag), endpoints hit "anchor"
  const engine = new DrawingEngine();
  const brush = engine.add("brush", "BTC/USD", anchors);
  const toPixel = (a: { timeSec: number; priceTick: bigint }) => ({
    x: bridge.timeToX(a.timeSec),
    y: bridge.priceToY(Number(a.priceTick)),
  });

  const midPt = toPixel(anchors[30]);
  const midHit = hitTestDrawing([brush], midPt.x, midPt.y, toPixel, 800, 600);
  expect(midHit).toMatchObject({ drawing: brush, hitKind: "body", anchorIndex: -1 });

  const startPt = toPixel(anchors[0]);
  const startHit = hitTestDrawing([brush], startPt.x, startPt.y, toPixel, 800, 600);
  expect(startHit).toMatchObject({ drawing: brush, hitKind: "anchor", anchorIndex: 0 });

  const endPt = toPixel(anchors[59]);
  const endHit = hitTestDrawing([brush], endPt.x, endPt.y, toPixel, 800, 600);
  expect(endHit).toMatchObject({ drawing: brush, hitKind: "anchor", anchorIndex: 59 });
});
