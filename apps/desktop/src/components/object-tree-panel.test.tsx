import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { DrawingObject } from "../drawings/drawing-engine";
import {
  ObjectTreePanel,
  type DrawingGroupNode,
  type ObjectTreeIndicatorItem,
} from "./object-tree-panel";

function makeDrawing(overrides: Partial<DrawingObject> & { id: string }): DrawingObject {
  return {
    kind: "trendline",
    symbol: "BTCUSDT",
    anchors: [
      { timeSec: 1700000000, priceTick: 100n },
      { timeSec: 1700003600, priceTick: 110n },
    ],
    color: "#2962ff",
    lineWidth: 2,
    lineStyle: "solid",
    groupId: null,
    ...overrides,
  };
}

function mockRowRects(container: HTMLElement) {
  const dropNodes = Array.from(container.querySelectorAll<HTMLElement>("[data-tree-drop]"));
  dropNodes.forEach((node, idx) => {
    const top = idx * 40;
    const bottom = top + 36;
    vi.spyOn(node, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: top,
      left: 0,
      right: 260,
      top,
      bottom,
      width: 260,
      height: 36,
      toJSON: () => ({}),
    });
  });
  const scrollContainer = container.querySelector<HTMLElement>(".overflow-y-auto");
  if (scrollContainer) {
    vi.spyOn(scrollContainer, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      right: 260,
      top: 0,
      bottom: 600,
      width: 260,
      height: 600,
      toJSON: () => ({}),
    });
  }
}

function dispatchPointer(
  target: Window | Element,
  type: "pointerdown" | "pointermove" | "pointerup",
  coords: { clientX: number; clientY: number; button?: number },
) {
  const evt = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: coords.clientX,
    clientY: coords.clientY,
    button: coords.button ?? 0,
  });
  fireEvent(target, evt);
}

function dragElementTo(source: HTMLElement, targetY: number, startY = 10) {
  dispatchPointer(source, "pointerdown", { button: 0, clientX: 50, clientY: startY });
  dispatchPointer(window, "pointermove", { clientX: 50, clientY: startY + 12 });
  dispatchPointer(window, "pointermove", { clientX: 50, clientY: targetY });
  dispatchPointer(window, "pointerup", { clientX: 50, clientY: targetY });
}

function renderPanel(overrides: Partial<React.ComponentProps<typeof ObjectTreePanel>> = {}) {
  const indicators: ObjectTreeIndicatorItem[] = [
    { id: "vwapKeyLevels", label: "VWAP Key Levels", kind: "orderflow", hidden: false },
    { id: "volume", label: "Vol", kind: "volume", hidden: false },
  ];
  const groups: DrawingGroupNode[] = [
    { id: "grp-1", name: "Support Zones", hidden: false, locked: false, collapsed: false },
    { id: "grp-2", name: "Targets", hidden: false, locked: false, collapsed: true },
  ];
  const drawings: DrawingObject[] = [
    makeDrawing({ id: "d-1", label: "Trend 1", groupId: null }),
    makeDrawing({ id: "d-2", label: "Trend 2", groupId: null }),
    makeDrawing({ id: "d-3", label: "Zone A", groupId: "grp-1" }),
  ];

  const props: React.ComponentProps<typeof ObjectTreePanel> = {
    symbol: "BTCUSDT",
    providerTag: "SPOT",
    timeframe: "15m",
    activeSubTab: "tree",
    onSubTabChange: vi.fn(),
    indicators,
    drawings,
    groups,
    selectedDrawingId: null,
    allDrawingsHidden: false,
    dataWindow: null,
    onToggleAllDrawingsHidden: vi.fn(),
    onCreateGroup: vi.fn(),
    onRenameGroup: vi.fn(),
    onToggleGroupCollapsed: vi.fn(),
    onToggleGroupHidden: vi.fn(),
    onToggleGroupLocked: vi.fn(),
    onDeleteGroup: vi.fn(),
    onToggleIndicatorHidden: vi.fn(),
    onOpenIndicatorSettings: vi.fn(),
    onRemoveIndicator: vi.fn(),
    onSelectDrawing: vi.fn(),
    onToggleDrawingHidden: vi.fn(),
    onToggleDrawingLocked: vi.fn(),
    onOpenDrawingSettings: vi.fn(),
    onRemoveDrawing: vi.fn(),
    onAssignDrawingGroup: vi.fn(),
    onReorderDrawing: vi.fn(),
    onReorderGroup: vi.fn(),
    onReorderIndicator: vi.fn(),
    onCollapse: vi.fn(),
    ...overrides,
  };

  const utils = render(<ObjectTreePanel {...props} />);
  mockRowRects(utils.container);
  return { ...utils, props };
}

describe("ObjectTreePanel drag-and-drop", () => {
  afterEach(() => {
    cleanup();
  });

  it("drops an ungrouped drawing into a collapsed folder and expands it", () => {
    const { container, props } = renderPanel();
    const drawingRow = container.querySelector<HTMLElement>(
      '[data-tree-drop="drawing"][data-tree-drop-id="d-1"]',
    )!;
    const collapsedFolder = container.querySelector<HTMLElement>(
      '[data-tree-drop="group"][data-tree-drop-id="grp-2"]',
    )!;
    const folderRect = collapsedFolder.getBoundingClientRect();

    dragElementTo(drawingRow, folderRect.top + 18, drawingRow.getBoundingClientRect().top + 18);

    expect(props.onAssignDrawingGroup).toHaveBeenCalledWith("d-1", "grp-2");
    expect(props.onToggleGroupCollapsed).toHaveBeenCalledWith("grp-2");
  });

  it("reorders drawings with correct reverse z-order mapping (visual before -> engine after)", () => {
    const { container, props } = renderPanel();
    const d1Row = container.querySelector<HTMLElement>(
      '[data-tree-drop="drawing"][data-tree-drop-id="d-1"]',
    )!;
    const d2Row = container.querySelector<HTMLElement>(
      '[data-tree-drop="drawing"][data-tree-drop-id="d-2"]',
    )!;
    const d2Rect = d2Row.getBoundingClientRect();

    // Drop on top half of d-2 -> visual "before" -> engine "after"
    dragElementTo(d1Row, d2Rect.top + 4, d1Row.getBoundingClientRect().top + 18);

    expect(props.onReorderDrawing).toHaveBeenCalledWith("d-1", "d-2", "after");
  });

  it("moves a grouped drawing out to root when dropped onto the root series header", () => {
    const { container, props } = renderPanel();
    const groupedRow = container.querySelector<HTMLElement>(
      '[data-tree-drop="drawing"][data-tree-drop-id="d-3"]',
    )!;
    const rootNode = container.querySelector<HTMLElement>('[data-tree-drop="root"]')!;
    const rootRect = rootNode.getBoundingClientRect();

    dragElementTo(groupedRow, rootRect.top + 10, groupedRow.getBoundingClientRect().top + 18);

    expect(props.onAssignDrawingGroup).toHaveBeenCalledWith("d-3", null);
  });

  it("moves a grouped drawing out and reorders it when dropped onto an ungrouped drawing", () => {
    const { container, props } = renderPanel();
    const groupedRow = container.querySelector<HTMLElement>(
      '[data-tree-drop="drawing"][data-tree-drop-id="d-3"]',
    )!;
    const ungroupedRow = container.querySelector<HTMLElement>(
      '[data-tree-drop="drawing"][data-tree-drop-id="d-2"]',
    )!;
    const targetRect = ungroupedRow.getBoundingClientRect();

    // Bottom half of d-2 -> visual "after" -> engine "before"
    dragElementTo(groupedRow, targetRect.bottom - 4, groupedRow.getBoundingClientRect().top + 18);

    expect(props.onAssignDrawingGroup).toHaveBeenCalledWith("d-3", null);
    expect(props.onReorderDrawing).toHaveBeenCalledWith("d-3", "d-2", "before");
  });

  it("reorders folders when dragging one folder over another", () => {
    const { container, props } = renderPanel();
    const grp2Row = container.querySelector<HTMLElement>(
      '[data-tree-drop="group"][data-tree-drop-id="grp-2"]',
    )!;
    const grp1Row = container.querySelector<HTMLElement>(
      '[data-tree-drop="group"][data-tree-drop-id="grp-1"]',
    )!;
    const grp1Rect = grp1Row.getBoundingClientRect();

    dragElementTo(grp2Row, grp1Rect.top + 4, grp2Row.getBoundingClientRect().top + 18);

    expect(props.onReorderGroup).toHaveBeenCalledWith("grp-2", "grp-1", "before");
  });

  it("reorders indicators when dragging one indicator over another", () => {
    const { container, props } = renderPanel();
    const volRow = container.querySelector<HTMLElement>(
      '[data-tree-drop="indicator"][data-tree-drop-id="volume"]',
    )!;
    const vwapRow = container.querySelector<HTMLElement>(
      '[data-tree-drop="indicator"][data-tree-drop-id="vwapKeyLevels"]',
    )!;
    const vwapRect = vwapRow.getBoundingClientRect();

    dragElementTo(volRow, vwapRect.top + 4, volRow.getBoundingClientRect().top + 18);

    expect(props.onReorderIndicator).toHaveBeenCalledWith("volume", "vwapKeyLevels", "before");
  });

  it("cancels an active drag when Escape is pressed", () => {
    const { container, props } = renderPanel();
    const d1Row = container.querySelector<HTMLElement>(
      '[data-tree-drop="drawing"][data-tree-drop-id="d-1"]',
    )!;
    const grp2Row = container.querySelector<HTMLElement>(
      '[data-tree-drop="group"][data-tree-drop-id="grp-2"]',
    )!;
    const folderRect = grp2Row.getBoundingClientRect();

    dispatchPointer(d1Row, "pointerdown", {
      button: 0,
      clientX: 50,
      clientY: d1Row.getBoundingClientRect().top + 18,
    });
    dispatchPointer(window, "pointermove", { clientX: 50, clientY: folderRect.top + 18 });
    fireEvent.keyDown(window, { key: "Escape" });
    dispatchPointer(window, "pointerup", { clientX: 50, clientY: folderRect.top + 18 });

    expect(props.onAssignDrawingGroup).not.toHaveBeenCalled();
    expect(props.onReorderDrawing).not.toHaveBeenCalled();
  });
});
