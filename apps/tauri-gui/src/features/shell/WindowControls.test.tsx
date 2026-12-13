// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import { WindowControls } from "./WindowControls.js";

describe("WindowControls", () => {
  it.each(["windows", "linux", "macos"] as const)(
    "renders minimize/maximize/close for %s (inert outside the webview)",
    (platform) => {
      render(<WindowControls mode="light" platform={platform} />);
      const group = screen.getByRole("group", { name: "Window controls" });
      expect(group.querySelectorAll("button")).toHaveLength(3);
      screen.getByRole("button", { name: "Close window" }).click();
    }
  );

  it("spans the title bar with Windows caption buttons", () => {
    render(<WindowControls mode="light" platform="windows" />);
    const close = screen.getByRole("button", { name: "Close window" });
    expect(close.className).toContain("cx-caption-close");
    expect(close.style.width).toBe("46px");
    expect(close.style.height).toBe(`${SHELL_METRICS.titlebarHeight}px`);
  });
});
