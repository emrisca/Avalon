import { expect, it } from "vitest";
import { computeTpoPeriodColor, SessionTpo, unmergeTpoDays } from "./session-tpo";

it("keeps separate sessions and derives POC and value area from half-hour counts", () => {
  const tpo = new SessionTpo(1);
  tpo.add(0, 100, 102);
  tpo.add(1799, 101, 101);
  tpo.add(1800, 101, 103);
  tpo.add(5400, 101, 101);
  tpo.add(86_400, 105, 105);
  tpo.add(120, 100, 100);

  const [first, second] = [...tpo.visible(0, 86_401)];
  expect(first.rows.find((row) => row.priceTick === 101n)?.periodMask).toBe(0b1011n);
  expect(first.rows.find((row) => row.priceTick === 100n)?.periodMask).toBe(1n);
  expect([first.poc, first.val, first.vah]).toEqual([101n, 101n, 102n]);
  expect(second.rows).toEqual([{ priceTick: 105n, periodMask: 1n }]);
  expect([...tpo.visible(86_400, 86_401)]).toEqual([second]);
});

it("merges adjacent sessions without collapsing their half-hour counts", () => {
  const tpo = new SessionTpo(1);
  tpo.add(0, 100, 102);
  tpo.add(86_400, 101, 103);
  tpo.add(172_800, 105, 105);
  const [merged, separate] = [...tpo.visible(0, 172_801, [86_400], 100)];
  expect([merged.time, merged.endTime, merged.poc, merged.val, merged.vah]).toEqual([0, 172_800, 101n, 100n, 103n]);
  expect(merged.days).toEqual([0, 86_400]);
  expect(merged.rows.find((row) => row.priceTick === 101n)?.periodMask).toBe((1n << 48n) | 1n);
  expect(separate.time).toBe(172_800);
  expect(separate.days).toEqual([172_800]);
  expect([...tpo.visible(0, 172_801)]).toHaveLength(3);
});

it("unmerges a multi-session TPO profile without affecting other merged profiles", () => {
  const tpo = new SessionTpo(1);
  const d0 = 0;
  const d1 = 86_400;
  const d2 = 172_800;
  const d3 = 259_200;
  const d4 = 345_600;
  for (const d of [d0, d1, d2, d3, d4]) tpo.add(d, 100, 102);

  // Merge d0+d1+d2 and separately merge d3+d4.
  const initialMerges = [d1, d2, d4];
  const [firstMerged, secondMerged] = [...tpo.visible(d0, d4 + 1, initialMerges)];
  expect(firstMerged.days).toEqual([d0, d1, d2]);
  expect(secondMerged.days).toEqual([d3, d4]);

  // Unmerge only the first merged profile.
  const nextMerges = unmergeTpoDays(initialMerges, firstMerged.days);
  expect(nextMerges).toEqual([d4]);

  const after = [...tpo.visible(d0, d4 + 1, nextMerges)];
  expect(after.map((p) => p.days)).toEqual([[d0], [d1], [d2], [d3, d4]]);
});

it("computes chronological period gradient reflecting the chosen base color", () => {
  // When gradient is disabled, returns flat base color
  expect(computeTpoPeriodColor("#575175", 0, 24, false)).toBe(computeTpoPeriodColor("#575175", 23, 24, false));

  // When enabled, early periods are darker than late periods while preserving the chosen hue
  const early = computeTpoPeriodColor("#2288cc", 0, 24, true);
  const late = computeTpoPeriodColor("#2288cc", 23, 24, true);
  expect(early).not.toBe(late);
  const parseRgb = (s: string) => s.match(/\d+/g)!.slice(0, 3).map(Number);
  const [er, eg, eb] = parseRgb(early);
  const [lr, lg, lb] = parseRgb(late);
  expect(lr).toBeGreaterThan(er);
  expect(lg).toBeGreaterThan(eg);
  expect(lb).toBeGreaterThan(eb);
  // Blue channel remains dominant (reflecting #2288cc)
  expect(eb).toBeGreaterThan(er);
  expect(lb).toBeGreaterThan(lr);
});

it("counts overlapping half-hours only once when using hourly letters", () => {
  const tpo = new SessionTpo(1);
  tpo.add(0, 100, 101);
  tpo.add(1800, 101, 102);
  tpo.add(3600, 101, 103);
  const [profile] = [...tpo.visible(0, 3600, [], 70, 60)];
  expect(profile.rows.find((row) => row.priceTick === 101n)?.periodMask).toBe(0b11n);
});
