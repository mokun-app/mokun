import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrayBridge } from "../../infrastructure/tauri/tray-bridge.js";
import { AgentKeepRunningNote } from "./AgentKeepRunningNote.js";

const shell = vi.hoisted(() => ({ bridge: null as unknown, available: true }));
vi.mock("../../infrastructure/tauri/tray-bridge.js", () => ({
  trayBridgeAvailable: () => shell.available,
  createTrayBridge: () => shell.bridge
}));

function bridge(mode: "tray" | "unsupported", enabled: boolean): TrayBridge {
  return {
    update: vi.fn(),
    status: vi.fn().mockResolvedValue({ mode, flatpak: false }),
    onAction: vi.fn(),
    onQuitRequest: vi.fn(),
    quit: vi.fn(),
    cancelQuit: vi.fn(),
    autostart: vi.fn().mockResolvedValue(enabled),
    setAutostart: vi.fn().mockResolvedValue(true)
  };
}

describe("AgentKeepRunningNote", () => {
  beforeEach(() => {
    shell.available = true;
  });

  it("says schedules need Mokun running and carries the login switch", async () => {
    const fake = bridge("tray", false);
    shell.bridge = fake;
    render(<AgentKeepRunningNote mode="light" />);
    expect(await screen.findByText(/only fire while Mokun is running/)).toBeTruthy();
    const toggle = await screen.findByRole("switch", { name: "Open Mokun at login" });
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    fireEvent.click(toggle);
    await waitFor(() => expect(fake.setAutostart).toHaveBeenCalledWith(true, expect.any(String)));
  });

  it("the page's notice leaves once the login start is on; the editor's line stays", async () => {
    shell.bridge = bridge("tray", true);
    const { container } = render(<AgentKeepRunningNote mode="light" onlyWhenOff />);
    await waitFor(() => expect(container.textContent).toBe(""));
    render(<AgentKeepRunningNote mode="light" />);
    expect(await screen.findByText(/only fire while Mokun is running/)).toBeTruthy();
  });

  it("draws nothing where the shell has no such setting", async () => {
    shell.bridge = bridge("unsupported", false);
    const { container } = render(<AgentKeepRunningNote mode="light" />);
    await waitFor(() => expect(container.textContent).toBe(""));
    shell.available = false;
    const outside = render(<AgentKeepRunningNote mode="light" />);
    expect(outside.container.textContent).toBe("");
  });
});
