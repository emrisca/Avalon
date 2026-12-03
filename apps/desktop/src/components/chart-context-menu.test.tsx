import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChartContextMenu, type ChartContextMenuProps } from "./chart-context-menu";

afterEach(() => {
  cleanup();
});

function makeProps(overrides: Partial<ChartContextMenuProps> = {}): ChartContextMenuProps {
  return {
    menu: {
      x: 100,
      y: 100,
      price: 50000,
      formattedPrice: "50,000.00",
    },
    symbol: "BTC/USD",
    studiesCount: 1,
    drawingCount: 0,
    lockCursorByTime: false,
    tableViewOpen: false,
    templates: [],
    onClose: vi.fn(),
    onResetView: vi.fn(),
    onMergeTpoProfile: vi.fn(),
    onUnmergeTpoProfile: vi.fn(),
    onCopyPrice: vi.fn(),
    onPaste: vi.fn(),
    onAddAlert: vi.fn(),
    onSellLimit: vi.fn(),
    onBuyStop: vi.fn(),
    onAddOrder: vi.fn(),
    onToggleLockCursor: vi.fn(),
    onToggleTableView: vi.fn(),
    onOpenObjectTree: vi.fn(),
    onApplyTemplate: vi.fn(),
    onApplyDefaults: vi.fn(),
    onRemoveIndicators: vi.fn(),
    onRemoveDrawings: vi.fn(),
    onOpenSettings: vi.fn(),
    ...overrides,
  };
}

describe("ChartContextMenu TPO actions", () => {
  it("shows Unmerge TPO profile when right-clicking a merged profile and calls onUnmergeTpoProfile", () => {
    const onUnmergeTpoProfile = vi.fn();
    const onClose = vi.fn();
    const days = [0, 86_400];
    render(
      <ChartContextMenu
        {...makeProps({
          menu: {
            x: 120,
            y: 120,
            price: 50000,
            formattedPrice: "50,000.00",
            tpoUnmergeDays: days,
          },
          onUnmergeTpoProfile,
          onClose,
        })}
      />,
    );

    expect(screen.queryByRole("menuitem", { name: "Merge with previous profile" })).toBeNull();
    const unmergeBtn = screen.getByRole("menuitem", { name: "Unmerge TPO profile" });
    fireEvent.click(unmergeBtn);
    expect(onUnmergeTpoProfile).toHaveBeenCalledWith(days);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows both Merge and Unmerge when a merged profile also has a previous session", () => {
    const onMergeTpoProfile = vi.fn();
    const onUnmergeTpoProfile = vi.fn();
    render(
      <ChartContextMenu
        {...makeProps({
          menu: {
            x: 120,
            y: 120,
            price: 50000,
            formattedPrice: "50,000.00",
            tpoMergeDay: 86_400,
            tpoUnmergeDays: [86_400, 172_800],
          },
          onMergeTpoProfile,
          onUnmergeTpoProfile,
        })}
      />,
    );

    expect(screen.getByRole("menuitem", { name: "Merge with previous profile" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Unmerge TPO profile" })).toBeTruthy();
  });

  it("hides Unmerge TPO profile when right-clicking an unmerged profile", () => {
    render(
      <ChartContextMenu
        {...makeProps({
          menu: {
            x: 120,
            y: 120,
            price: 50000,
            formattedPrice: "50,000.00",
            tpoMergeDay: 86_400,
          },
        })}
      />,
    );

    expect(screen.getByRole("menuitem", { name: "Merge with previous profile" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Unmerge TPO profile" })).toBeNull();
  });
});
