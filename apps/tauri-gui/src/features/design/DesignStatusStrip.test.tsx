// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { transientMs } from "../../ui/theme/tokens.js";
import { DesignStatusStrip } from "./DesignStatusStrip.js";

const none = { mode: "light" as const, error: null, progress: null, notice: null };

describe("DesignStatusStrip", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("lets a confirmation leave by itself", () => {
    const onDismiss = vi.fn();
    render(<DesignStatusStrip {...none} notice={{ text: "Saved.", onDismiss, passing: true }} />);
    expect(screen.getByRole("status").textContent).toContain("Saved.");
    act(() => void vi.advanceTimersByTime(transientMs.toast));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("keeps a failure and a refusal until they are dismissed", () => {
    const onDismiss = vi.fn();
    const { rerender } = render(
      <DesignStatusStrip {...none} error={{ text: "Disk full", onDismiss }} />
    );
    act(() => void vi.advanceTimersByTime(transientMs.toast * 10));
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Disk full");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    rerender(<DesignStatusStrip {...none} notice={{ text: "Not this one.", onDismiss }} />);
    act(() => void vi.advanceTimersByTime(transientMs.toast * 10));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
