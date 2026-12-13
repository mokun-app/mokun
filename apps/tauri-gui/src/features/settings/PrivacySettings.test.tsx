import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PrivacySettings } from "./PrivacySettings.js";

describe("PrivacySettings", () => {
  it("renders the app-wide notes and links project decisions to the project group", () => {
    const onOpenProjectPane = vi.fn();
    render(
      <PrivacySettings mode="light" platform="windows" onOpenProjectPane={onOpenProjectPane} />
    );
    expect(screen.getByText("Local-first")).toBeDefined();
    expect(screen.getByText("Web pages")).toBeDefined();
    expect(screen.getByText("Bundled browser")).toBeDefined();
    // Windows names its own store and device, never the Mac's.
    expect(screen.getByText(/stay on this PC.*Windows Credential Manager/)).toBeDefined();
    expect(screen.getByText("No Mokun cloud account required")).toBeDefined();
    // The Memory toggle is per project now — no switch on this pane.
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByText("Memory for this project…"));
    expect(onOpenProjectPane).toHaveBeenCalledWith("memory");
  });
});
