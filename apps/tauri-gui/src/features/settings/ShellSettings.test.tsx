// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ShellSettings } from "./ShellSettings.js";

describe("ShellSettings", () => {
  it("reports the selected inspector mode and dispatches changes", () => {
    const onSelectInspectorMode = vi.fn();
    render(
      <ShellSettings
        mode="light"
        inspectorMode="auto"
        onSelectInspectorMode={onSelectInspectorMode}
      />
    );
    const auto = screen.getByRole("radio", { name: "Auto" });
    expect(auto.getAttribute("aria-checked")).toBe("true");
    screen.getByRole("radio", { name: "Always hide" }).click();
    expect(onSelectInspectorMode).toHaveBeenCalledWith("hidden");
  });
});
