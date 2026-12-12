import { describe, expect, it } from "vitest";
import { pineArtifact } from "./pine-sidecar-client";

describe("Pine runner visual mapping", () => {
  it("normalizes millisecond prices, omitted bars, input options, and filled boundaries", () => {
    const artifact = pineArtifact("pine:test", "Chart indicator", [60, 120, 180], {
      declarationType: "indicator",
      inputsMeta: [{ type: "int", varId: "length", title: "Length", defval: 5, options: [3, 5, 8] }],
      visuals: {
        overlays: [{ id: "line1", name: "Average", kind: "line", style: "stepline", overlay: true,
          data: [{ t: 60_000, y: "__pine_nan__" }, { t: 180_000, y: 15.125, color: "#ffae00" }] }],
        fills: [{ color: "#0000ff50", points: [{ t: 60_000, y1: 5, y2: 2 },
          { t: 120_000, y1: "__pine_inf__", y2: 4 }] }],
        hlines: [{ id: "one", title: "Quote", price: 1 }],
        barColors: [{ t: 120_000, color: "#ff0000" }],
        drawings: [{ kind: "line", xloc: "bi", x1: 0, x2: 2, y1: 1, y2: 5 }],
      },
    });
    expect(artifact.meta.runtime).toBe("pine-sidecar");
    expect(artifact.inputs[0].options).toEqual([3, 5, 8]);
    expect(artifact.plots[0]).toMatchObject({
      kind: "stepline", values: ["__AVALON_NAN__", null, 15.125], colors: [null, null, "#ffae00"],
    });
    expect(artifact.fillBands[0].points?.[1]).toEqual({ time: 120, a: "__AVALON_POS_INF__", b: 4 });
    expect(artifact.drawings[0]).toMatchObject({ from: { time: 60 }, to: { time: 180 } });
    expect(artifact.barColors).toEqual([null, "#ff0000", null]);
  });
});
