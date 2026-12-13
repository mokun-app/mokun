// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { WindowTitleBar } from "./WindowTitleBar.js";

describe("WindowTitleBar", () => {
  it("keeps the Swift-equivalent titlebar empty outside the native shell", () => {
    render(<WindowTitleBar mode="light" />);
    const titlebar = screen.getByLabelText("Window title bar");
    expect(titlebar.textContent).toBe("");
    expect(titlebar.querySelectorAll("button")).toHaveLength(0);
    expect(titlebar.hasAttribute("data-tauri-drag-region")).toBe(true);
  });
});
