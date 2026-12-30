// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TranscriptFindBar } from "./TranscriptFindBar.js";

function props(overrides: Partial<Parameters<typeof TranscriptFindBar>[0]> = {}) {
  return {
    mode: "light" as const,
    query: "deploy",
    matchCount: 3,
    activeIndex: 1,
    onQueryChange: vi.fn(),
    onNext: vi.fn(),
    onPrevious: vi.fn(),
    onDismiss: vi.fn(),
    ...overrides
  };
}

describe("TranscriptFindBar", () => {
  it("shows position, routes key input, and navigates", () => {
    const p = props();
    render(<TranscriptFindBar {...p} />);
    expect(screen.getByText("Message 2 of 3")).toBeDefined();
    fireEvent.change(screen.getByLabelText("Find in thread"), { target: { value: "dep" } });
    expect(p.onQueryChange).toHaveBeenCalledWith("dep");
    fireEvent.keyDown(screen.getByLabelText("Find in thread"), { key: "Enter" });
    expect(p.onNext).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Previous match"));
    expect(p.onPrevious).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Close find"));
    expect(p.onDismiss).toHaveBeenCalled();
  });

  it("reports no matches and disables navigation", () => {
    render(<TranscriptFindBar {...props({ matchCount: 0 })} />);
    expect(screen.getByText("No matches")).toBeDefined();
    expect((screen.getByLabelText("Next match") as HTMLButtonElement).disabled).toBe(true);
  });
});
