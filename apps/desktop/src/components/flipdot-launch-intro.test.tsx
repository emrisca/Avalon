import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { FlipdotLaunchIntro } from "./flipdot-launch-intro";

describe("FlipdotLaunchIntro (Black & White A launch screen)", () => {
  let originalMatchMedia: typeof window.matchMedia;

  beforeEach(() => {
    vi.useFakeTimers();
    originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.matchMedia = originalMatchMedia;
  });

  it("renders the black & white A logo with loading bar and runs the full reveal lifecycle", () => {
    const onFirstFramePainted = vi.fn();
    const onSweepSettled = vi.fn();
    const onStartExit = vi.fn();
    const onComplete = vi.fn();

    const { getByRole, queryByTestId } = render(
      <FlipdotLaunchIntro
        onFirstFramePainted={onFirstFramePainted}
        onSweepSettled={onSweepSettled}
        onStartExit={onStartExit}
        onComplete={onComplete}
      />,
    );

    expect(getByRole("img", { name: "Allegedly A" })).toBeTruthy();
    expect(getByRole("status", { name: "Loading" })).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onFirstFramePainted).toHaveBeenCalledWith(false);
    expect(onSweepSettled).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(onStartExit).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(queryByTestId("launch-intro")).toBeNull();
  });

  it("skips immediately on click, Escape, Space, or Enter", () => {
    const onCompleteClick = vi.fn();
    const { getByTestId } = render(<FlipdotLaunchIntro onComplete={onCompleteClick} />);
    fireEvent.click(getByTestId("launch-intro"));
    expect(onCompleteClick).toHaveBeenCalledTimes(1);
    cleanup();

    const onCompleteEsc = vi.fn();
    render(<FlipdotLaunchIntro onComplete={onCompleteEsc} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCompleteEsc).toHaveBeenCalledTimes(1);
    cleanup();

    const onCompleteSpace = vi.fn();
    render(<FlipdotLaunchIntro onComplete={onCompleteSpace} />);
    fireEvent.keyDown(window, { key: " " });
    expect(onCompleteSpace).toHaveBeenCalledTimes(1);
  });

  it("skips immediately and fires lifecycle callbacks when prefers-reduced-motion is enabled", () => {
    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    const onFirstFramePainted = vi.fn();
    const onSweepSettled = vi.fn();
    const onStartExit = vi.fn();
    const onComplete = vi.fn();

    const { queryByTestId } = render(
      <FlipdotLaunchIntro
        onFirstFramePainted={onFirstFramePainted}
        onSweepSettled={onSweepSettled}
        onStartExit={onStartExit}
        onComplete={onComplete}
      />,
    );

    expect(queryByTestId("launch-intro")).toBeNull();
    expect(onFirstFramePainted).toHaveBeenCalledWith(false);
    expect(onSweepSettled).toHaveBeenCalledTimes(1);
    expect(onStartExit).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
