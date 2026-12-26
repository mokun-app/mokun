import { describe, expect, it, vi } from "vitest";
import { BrowserPaneActionNote } from "./browser-pane-action-note.js";

describe("BrowserPaneActionNote", () => {
  it("keeps the last action and announces it", () => {
    const onChange = vi.fn();
    const note = new BrowserPaneActionNote(onChange);

    note.record("agent", "Opened example.test");
    note.record("user", "Reloaded");

    expect(note.lastAction).toMatchObject({ actor: "user", label: "Reloaded" });
    expect(note.lastAction?.at).toBeGreaterThan(0);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("counts unwatched openings and announces nothing for them", () => {
    const onChange = vi.fn();
    const note = new BrowserPaneActionNote(onChange);
    const { reveal } = note;

    reveal();
    note.reveal();

    expect(note.revealSeq).toBe(2);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("forgets the last action but not the openings", () => {
    const note = new BrowserPaneActionNote(() => undefined);
    note.reveal();
    note.record("agent", "Closed a tab");

    note.forget();

    expect(note.lastAction).toBeUndefined();
    expect(note.revealSeq).toBe(1);
  });

  it("hands out hooks that work detached", () => {
    const onChange = vi.fn();
    const { notify } = new BrowserPaneActionNote(onChange);

    notify();

    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
