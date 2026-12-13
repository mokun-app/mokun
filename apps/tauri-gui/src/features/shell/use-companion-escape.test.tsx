// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { useRef, type JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import { useCompanionEscape, type CompanionEscapeActions } from "./use-companion-escape.js";

function Pane(props: { actions: CompanionEscapeActions }): JSX.Element {
  const ref = useRef<HTMLDivElement | null>(null);
  useCompanionEscape(ref, props.actions);
  return (
    <div ref={ref}>
      <button type="button">inside</button>
    </div>
  );
}

const press = (target: Element = document.body): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
};

describe("useCompanionEscape", () => {
  it("leaves expanded first, then closes", () => {
    const onClose = vi.fn();
    const onToggleExpanded = vi.fn();
    const view = render(<Pane actions={{ expanded: true, onToggleExpanded, onClose }} />);
    press();
    expect(onToggleExpanded).toHaveBeenCalledOnce();
    view.rerender(<Pane actions={{ expanded: false, onToggleExpanded, onClose }} />);
    press();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("leaves the key alone when a pane that cannot close has nothing to leave", () => {
    const onToggleExpanded = vi.fn();
    const view = render(<Pane actions={{ expanded: false, onToggleExpanded }} />);
    expect(press().defaultPrevented).toBe(false);
    expect(onToggleExpanded).not.toHaveBeenCalled();
    view.rerender(<Pane actions={{ expanded: true, onToggleExpanded }} />);
    expect(press().defaultPrevented).toBe(true);
    expect(onToggleExpanded).toHaveBeenCalledOnce();
  });

  it("lets the pane close its innermost layer first and keeps the pane", () => {
    const onClose = vi.fn();
    const layers = [true, false];
    const claim = vi.fn(() => layers.shift() ?? false);
    render(<Pane actions={{ expanded: false, onClose, claim }} />);
    const first = press(document.querySelector("button")!);
    expect(first.defaultPrevented).toBe(true);
    expect(onClose, "a mode or panel was closed, the pane stays").not.toHaveBeenCalled();
    press();
    expect(onClose, "nothing left to close: the pane closes").toHaveBeenCalledOnce();
  });

  it("leaves a key typed into a field to the field", () => {
    const claim = vi.fn(() => true);
    render(<Pane actions={{ expanded: false, onClose: vi.fn(), claim }} />);
    const input = document.createElement("input");
    document.body.append(input);
    press(input);
    expect(claim).not.toHaveBeenCalled();
    input.remove();
  });
});
