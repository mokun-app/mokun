// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const show = vi.fn(async (_atCursor: boolean) => {});
vi.mock("../../infrastructure/tauri/window-chrome.js", () => ({
  DRAG_REGION_ATTRIBUTE: "data-tauri-drag-region",
  showWindowSystemMenu: (atCursor: boolean) => show(atCursor)
}));

import { isEmptyCaptionTarget, useWindowSystemMenu } from "./use-window-system-menu.js";

function Probe({ platform }: { platform: "windows" | "linux" }) {
  useWindowSystemMenu(platform);
  return (
    <div data-tauri-drag-region data-testid="bar">
      <button type="button" data-testid="control">
        x
      </button>
    </div>
  );
}

afterEach(() => show.mockClear());

describe("window system menu", () => {
  it("opens at the cursor on an empty title-bar spot, not over a control", () => {
    const { getByTestId } = render(<Probe platform="windows" />);
    const bar = getByTestId("bar");
    expect(
      bar.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
    ).toBe(false);
    expect(show).toHaveBeenCalledWith(true);
    show.mockClear();
    getByTestId("control").dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
    );
    expect(show).not.toHaveBeenCalled();
    expect(isEmptyCaptionTarget(getByTestId("control"))).toBe(false);
  });

  it("opens from the window's top-left on Alt+Space, once per press", () => {
    render(<Probe platform="windows" />);
    const press = (init: KeyboardEventInit) =>
      document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
    press({ code: "Space", altKey: true });
    press({ code: "Space", altKey: true, repeat: true });
    press({ code: "Space" });
    expect(show.mock.calls).toEqual([[false]]);
  });

  it("stays off outside Windows", () => {
    const { getByTestId } = render(<Probe platform="linux" />);
    getByTestId("bar").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", altKey: true }));
    expect(show).not.toHaveBeenCalled();
  });
});
