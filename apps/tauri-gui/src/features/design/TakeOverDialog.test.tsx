// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TakeOverPhase } from "../../app/use-take-over.js";
import { readTakeOverPreview } from "../../domain/design-take-over.js";
import { TakeOverDialog } from "./TakeOverDialog.js";

afterEach(cleanup);

const preview = readTakeOverPreview({
  success: true,
  changes: [{ id: "b", side: "both", action: "changed", tag: "h1", text: "Welcome" }],
  counts: { theirs: 0, ours: 0, both: 1 },
  conflicts: true
});

function ready(error: string | null = null): TakeOverPhase {
  if (!preview) throw new Error("preview refused");
  return { kind: "ready", preview, picks: {}, working: false, error };
}

function draw(phase: TakeOverPhase) {
  const handlers = { onPick: vi.fn(), onAnswer: vi.fn(), onClose: vi.fn() };
  render(<TakeOverDialog mode="light" phase={phase} from="From your chat" {...handlers} />);
  return handlers;
}

describe("TakeOverDialog", () => {
  it("announces its question and offers the three answers and Not now", () => {
    const { onAnswer } = draw(ready());
    expect(screen.getByRole("dialog", { name: "Which version do you want to keep?" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep both" }));
    expect(onAnswer).toHaveBeenCalledWith("both");
    fireEvent.click(screen.getByRole("button", { name: "From your chat" }));
    expect(onAnswer).toHaveBeenCalledWith("theirs");
    expect(screen.getByRole("button", { name: "Yours" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
  });

  it("Escape is Not now", () => {
    const { onClose } = draw(ready());
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("decides one element in the folded details", () => {
    const { onPick } = draw(ready());
    expect(screen.queryByRole("radio", { name: "Yours" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Details per element" }));
    fireEvent.click(screen.getByRole("radio", { name: "Yours" }));
    expect(onPick).toHaveBeenCalledWith("b", "ours");
  });

  it("shows the runtime's refusal and a refused preview offers only Not now", () => {
    draw(ready("This page changed since you opened it."));
    expect(screen.getByRole("alert").textContent).toContain("changed since you opened it");
    cleanup();
    draw({ kind: "failed", message: "The page this one was copied from is no longer there." });
    expect(screen.getAllByRole("button").map((button) => button.textContent)).not.toContain(
      "Take over"
    );
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
  });
});
