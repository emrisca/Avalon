import { expect, it } from "vitest";
import { futureGridOffsets } from "./future-grid";

it("keeps UTC grid boundaries anchored while scrolling past the last candle", () => {
  const last = Date.UTC(2026, 10, 29, 12, 7) / 1000;
  expect(futureGridOffsets(last, 60, 8, -10, 40)).toEqual([8, 23, 38]);
  expect(futureGridOffsets(last, 60, 8, 15, 40)).toEqual([23, 38]);
  expect(futureGridOffsets(last + 60, 60, 8, 0, 40)).toEqual([7, 22, 37]);
});

it("projects real calendar boundaries across leap days", () => {
  const last = Date.UTC(2024, 0, 31) / 1000;
  expect(futureGridOffsets(last, 86400, 5, 0, 61)).toEqual([1, 30, 61]);
});
