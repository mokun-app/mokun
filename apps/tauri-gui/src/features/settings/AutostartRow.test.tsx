import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TrayBridge } from "../../infrastructure/tauri/tray-bridge.js";
import { AutostartRow, trayStatusNote } from "./AutostartRow.js";

function bridge(mode: "tray" | "minimize" | "unsupported", enabled = false): TrayBridge {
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

describe("AutostartRow", () => {
  it("explains the minimize fallback when no tray host exists", async () => {
    render(<AutostartRow mode="light" bridge={bridge("minimize")} />);
    expect(await screen.findByText(/No system tray was found/)).toBeTruthy();
  });

  it("turns autostart on through the shell", async () => {
    const shell = bridge("tray");
    render(<AutostartRow mode="light" bridge={shell} />);
    fireEvent.click(await screen.findByRole("switch", { name: "Open Mokun at login" }));
    await waitFor(() => expect(shell.setAutostart).toHaveBeenCalledWith(true, expect.any(String)));
  });

  it("shows the setting off with a note when the system said no", async () => {
    const shell = bridge("tray");
    vi.mocked(shell.setAutostart).mockResolvedValue(false);
    render(<AutostartRow mode="light" bridge={shell} />);
    const toggle = await screen.findByRole("switch", { name: "Open Mokun at login" });
    fireEvent.click(toggle);
    expect(await screen.findByText(/did not allow starting Mokun at login/)).toBeTruthy();
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("renders nothing without a shell or on macOS", async () => {
    const { container } = render(<AutostartRow mode="light" bridge={null} />);
    expect(container.textContent).toBe("");
    expect(trayStatusNote({ mode: "unsupported", flatpak: false })).toBeNull();
  });
});
