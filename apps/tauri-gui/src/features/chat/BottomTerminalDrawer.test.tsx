// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { BottomTerminalDrawer } from "./BottomTerminalDrawer.js";

function drawer(stored: number, maximum: number, commit = vi.fn()) {
  render(
    <BottomTerminalDrawer mode="light" open size={{ stored, maximum, commit }}>
      <div>terminal body</div>
    </BottomTerminalDrawer>
  );
  return {
    commit,
    frame: screen.getByLabelText("Bottom terminal"),
    handle: screen.getByRole("separator", { name: "Resize terminal" })
  };
}

describe("BottomTerminalDrawer", () => {
  it("paints the stored height clamped into the column maximum", () => {
    const { frame } = drawer(500, 288);
    expect(frame.style.height).toBe("288px");
    expect(screen.getByText("terminal body")).toBeDefined();
  });

  it("drags from the handle and persists on release", () => {
    const { frame, handle, commit } = drawer(240, 288);
    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 700 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 670 });
    expect(frame.style.height).toBe("270px");
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 670 });
    expect(commit).toHaveBeenCalledWith(270);
  });

  it("resizes from the keyboard within bounds", () => {
    const { handle, commit } = drawer(240, 288);
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(commit).toHaveBeenLastCalledWith(256);
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(commit).toHaveBeenLastCalledWith(224);
    expect(handle.getAttribute("aria-valuenow")).toBe("240");
  });

  it("stays mounted once opened, so the terminal's shells survive a close", () => {
    const size = { stored: 240, maximum: 288, commit: vi.fn() };
    const view = render(
      <BottomTerminalDrawer mode="light" open={false} size={size}>
        <div>terminal body</div>
      </BottomTerminalDrawer>
    );
    // Never opened: nothing is started.
    expect(screen.queryByText("terminal body")).toBeNull();

    view.rerender(
      <BottomTerminalDrawer mode="light" open size={size}>
        <div>terminal body</div>
      </BottomTerminalDrawer>
    );
    expect(screen.getByLabelText("Bottom terminal").hidden).toBe(false);

    view.rerender(
      <BottomTerminalDrawer mode="light" open={false} size={size}>
        <div>terminal body</div>
      </BottomTerminalDrawer>
    );
    const frame = screen.getByLabelText("Bottom terminal");
    expect(screen.getByText("terminal body")).toBeDefined();
    expect(frame.hidden).toBe(true);
    expect(frame.style.display).toBe("none");
  });
});
