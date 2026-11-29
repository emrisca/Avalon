import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LayoutPicker, readLayout } from "./chart-layout";

afterEach(() => {
  cleanup();
  localStorage.removeItem("allegedly.chartLayout.v1");
});

it("offers the four chart layouts and restores focus after choosing one", () => {
  const choose = vi.fn();
  render(<LayoutPicker value="rows" onChange={choose} />);
  const button = screen.getByRole("button", { name: "Window layout" });
  fireEvent.click(button);
  expect(screen.getByRole("button", { name: "Stacked" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Four charts" }));
  expect(choose).toHaveBeenCalledWith("quad");
  expect(document.activeElement).toBe(button);
  expect(screen.queryByRole("group", { name: "Chart layouts" })).toBeNull();
});

it("restores saved layouts and falls back to a single chart for unknown values", () => {
  localStorage.setItem("allegedly.chartLayout.v1", "columns");
  expect(readLayout()).toBe("columns");
  localStorage.setItem("allegedly.chartLayout.v1", "__proto__");
  expect(readLayout()).toBe("single");
});
