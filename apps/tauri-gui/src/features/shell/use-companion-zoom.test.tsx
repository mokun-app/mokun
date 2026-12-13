// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { useRef, type JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  companionZoomOwns,
  useCompanionZoom,
  zoomFocusedCompanionPane
} from "./use-companion-zoom.js";

function Pane(props: {
  onZoomKey?: ((key: "in" | "out" | "reset" | "fit") => void) | undefined;
}): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  useCompanionZoom(ref, props.onZoomKey);
  return (
    <div>
      <div ref={ref}>
        <button type="button">inside</button>
        <input aria-label="field" />
      </div>
      <button type="button">outside</button>
    </div>
  );
}

const press = (target: Element, init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

describe("zoomFocusedCompanionPane", () => {
  it("steps the pane the focus rests on, and no other", () => {
    const onZoomKey = vi.fn();
    const view = render(<Pane onZoomKey={onZoomKey} />);
    view.getByText("outside").focus();
    expect(zoomFocusedCompanionPane("in")).toBe(false);
    expect(companionZoomOwns(view.getByText("outside"))).toBe(false);
    view.getByText("inside").focus();
    expect(companionZoomOwns(view.getByText("inside"))).toBe(true);
    expect(zoomFocusedCompanionPane("fit")).toBe(true);
    expect(onZoomKey).toHaveBeenCalledWith("fit");
    view.getByLabelText("field").focus();
    expect(zoomFocusedCompanionPane("in")).toBe(false);
  });
});

describe("useCompanionZoom", () => {
  it("zooms on the page chords while the focus is on the pane's chrome", () => {
    const onZoomKey = vi.fn();
    const view = render(<Pane onZoomKey={onZoomKey} />);
    const inside = view.getByText("inside");
    expect(press(inside, { key: "=", metaKey: true }).defaultPrevented).toBe(true);
    press(inside, { key: "-", ctrlKey: true });
    press(inside, { key: "0", metaKey: true });
    press(inside, { key: "9", metaKey: true });
    expect(onZoomKey.mock.calls.map((call) => call[0])).toEqual(["in", "out", "reset", "fit"]);
  });

  it("leaves the keys to a field, to anything outside the pane and to a bare key", () => {
    const onZoomKey = vi.fn();
    const view = render(<Pane onZoomKey={onZoomKey} />);
    expect(press(view.getByLabelText("field"), { key: "=", metaKey: true }).defaultPrevented).toBe(
      false
    );
    expect(press(view.getByText("outside"), { key: "=", metaKey: true }).defaultPrevented).toBe(
      false
    );
    expect(press(document.body, { key: "=", metaKey: true }).defaultPrevented).toBe(false);
    expect(press(view.getByText("inside"), { key: "=" }).defaultPrevented).toBe(false);
    expect(onZoomKey).not.toHaveBeenCalled();
  });

  it("does nothing without a handler", () => {
    const view = render(<Pane />);
    expect(press(view.getByText("inside"), { key: "=", metaKey: true }).defaultPrevented).toBe(
      false
    );
  });
});
