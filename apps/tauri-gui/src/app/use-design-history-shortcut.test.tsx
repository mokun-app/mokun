// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  historyChord,
  takesText,
  stepHistory,
  useDesignHistoryShortcut
} from "./use-design-history-shortcut.js";

const key = (init: Partial<KeyboardEvent> & { key: string }) => ({
  code: `Key${init.key.toUpperCase()}`,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...init
});

describe("historyChord", () => {
  it("reads the platform's undo and redo chords", () => {
    expect(historyChord(key({ key: "z", metaKey: true }), "macos")).toBe("undo");
    expect(historyChord(key({ key: "z", metaKey: true, shiftKey: true }), "macos")).toBe("redo");
    expect(historyChord(key({ key: "z", ctrlKey: true }), "linux")).toBe("undo");
    expect(historyChord(key({ key: "z", ctrlKey: true, shiftKey: true }), "linux")).toBe("redo");
  });

  it("reads Ctrl+Y as redo on Windows only", () => {
    expect(historyChord(key({ key: "y", ctrlKey: true }), "windows")).toBe("redo");
    expect(historyChord(key({ key: "y", ctrlKey: true }), "linux")).toBeNull();
    expect(historyChord(key({ key: "y", ctrlKey: true, altKey: true }), "windows")).toBeNull();
  });

  it("leaves every other key alone", () => {
    expect(historyChord(key({ key: "z" }), "macos")).toBeNull();
    expect(historyChord(key({ key: "x", metaKey: true }), "macos")).toBeNull();
    expect(historyChord(key({ key: "z", metaKey: true, altKey: true }), "macos")).toBeNull();
  });
});

describe("takesText", () => {
  it("is true for fields and editable elements, not for buttons or the page", () => {
    document.body.innerHTML = `
      <input id="a" /><textarea id="b"></textarea><div id="c" contenteditable="true"><span id="d"></span></div>
      <div role="textbox" id="e"></div><button id="f"></button>`;
    const el = (id: string) => document.getElementById(id);
    expect(takesText(el("a"))).toBe(true);
    expect(takesText(el("b"))).toBe(true);
    expect(takesText(el("d"))).toBe(true);
    expect(takesText(el("e"))).toBe(true);
    expect(takesText(el("f"))).toBe(false);
    expect(takesText(document.body)).toBe(false);
    expect(takesText(null)).toBe(false);
  });
});

function Probe(props: {
  undo: boolean;
  redo: boolean;
  run: (direction: "undo" | "redo") => void;
  active?: boolean;
}) {
  const change = { id: "r", source: "user" as const, kind: "edit", label: "", startedAt: 0 };
  useDesignHistoryShortcut(
    { undo: props.undo ? change : null, redo: props.redo ? change : null, run: props.run },
    "macos",
    props.active ?? true
  );
  return (
    <div>
      <button>page</button>
      <input aria-label="field" />
    </div>
  );
}

describe("useDesignHistoryShortcut", () => {
  it("steps the history on the chord and takes the key from the browser", () => {
    const run = vi.fn();
    render(<Probe undo redo run={run} />);
    const event = new KeyboardEvent("keydown", {
      key: "z",
      code: "KeyZ",
      metaKey: true,
      bubbles: true,
      cancelable: true
    });
    screen.getByText("page").dispatchEvent(event);
    expect(run).toHaveBeenCalledWith("undo");
    expect(event.defaultPrevented).toBe(true);
    fireEvent.keyDown(screen.getByText("page"), {
      key: "z",
      code: "KeyZ",
      metaKey: true,
      shiftKey: true
    });
    expect(run).toHaveBeenLastCalledWith("redo");
  });

  it("leaves the key to a text field, to a step that is not reachable, and to an inactive view", () => {
    const run = vi.fn();
    const { rerender } = render(<Probe undo redo={false} run={run} />);
    fireEvent.keyDown(screen.getByLabelText("field"), { key: "z", code: "KeyZ", metaKey: true });
    expect(run).not.toHaveBeenCalled();
    // Nothing to redo: the key stays the browser's.
    const event = new KeyboardEvent("keydown", {
      key: "z",
      code: "KeyZ",
      metaKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true
    });
    screen.getByText("page").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    rerender(<Probe undo redo run={run} active={false} />);
    fireEvent.keyDown(screen.getByText("page"), { key: "z", code: "KeyZ", metaKey: true });
    expect(run).not.toHaveBeenCalled();
  });
});

describe("stepHistory", () => {
  it("runs a step only where its change is reachable", () => {
    const run = vi.fn();
    const change = { id: "r", source: "user" as const, kind: "edit", label: "", startedAt: 0 };
    const history = { undo: change, redo: null, run };
    expect(stepHistory(history, "undo")).toBe(true);
    expect(stepHistory(history, "redo")).toBe(false);
    expect(run.mock.calls).toEqual([["undo"]]);
  });
});
