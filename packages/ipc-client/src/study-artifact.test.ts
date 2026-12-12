import { describe, expect, it } from "vitest";
import { decodeStudyFixedSample, decodeStudySample, encodeStudySample, finiteStudySample,
  legacyStudyArtifact, STUDY_GAP_I64 } from "./study-artifact.js";

describe("study artifact samples", () => {
  it("preserves distinct non-finite values through JSON and normalizes them for rendering", () => {
    const values = [null, NaN, Infinity, -Infinity, 3.25];
    const wire = values.map(encodeStudySample);
    const read = JSON.parse(JSON.stringify(wire)) as typeof wire;
    expect(read.map(decodeStudySample)).toEqual(values);
    expect(read.map(finiteStudySample)).toEqual([null, null, null, null, 3.25]);
    expect(decodeStudySample("__AVALON_NA__")).toBeNull();
    expect(decodeStudyFixedSample(STUDY_GAP_I64)).toBeNull();
    expect(decodeStudyFixedSample(999999999999999999n)).toBe(999999999999999999n);
    expect(legacyStudyArtifact("demo", "Demo", true, values, "native").plots[0].values).toEqual(wire);
  });
});
