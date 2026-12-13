// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OsSandboxStatusRow } from "./OsSandboxStatusRow.js";
import type { OsSandboxStatusView } from "../../domain/settings-extras.js";

function status(overrides: Partial<OsSandboxStatusView> = {}): OsSandboxStatusView {
  return {
    platform: "linux",
    helper: "bwrap",
    mode: "require",
    required: true,
    ready: false,
    reason: "bubblewrap (bwrap) is not installed.",
    remediation: "Install bubblewrap from your distribution, then Recheck.",
    canSetUp: false,
    loopbackClosed: false,
    ...overrides
  };
}

afterEach(cleanup);

describe("OsSandboxStatusRow", () => {
  it("explains a missing helper and rechecks on demand", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce(status())
      .mockResolvedValueOnce(status({ ready: true, reason: null, remediation: null }));
    render(<OsSandboxStatusRow mode="light" actions={{ load, setUp: vi.fn() }} />);

    expect(await screen.findByText(/local commands are refused/)).toBeDefined();
    expect(screen.getByText("bubblewrap (bwrap) is not installed.")).toBeDefined();
    expect(screen.getByText(/Install bubblewrap/)).toBeDefined();
    expect(screen.queryByText("Set up sandbox")).toBeNull();

    fireEvent.click(screen.getByText("Recheck"));
    await waitFor(() => expect(load).toHaveBeenLastCalledWith(true));
    expect(await screen.findByText(/bubblewrap is active/)).toBeDefined();
    expect(screen.queryByText("Recheck")).toBeNull();
  });

  it("offers the Windows one-time setup and reports a cancelled prompt", async () => {
    const pending = status({
      platform: "win32",
      helper: "srt-win",
      canSetUp: true,
      reason: "Sandbox user is not provisioned",
      remediation: "Set up the Windows sandbox once: Settings › Shell & security › Set up sandbox."
    });
    const setUp = vi.fn().mockResolvedValue({ status: pending, cancelled: true });
    render(
      <OsSandboxStatusRow
        mode="dark"
        actions={{ load: vi.fn().mockResolvedValue(pending), setUp }}
      />
    );

    // Machine-wide, so the row says so; the hint naming this very button is not repeated.
    expect(await screen.findByText(/not ready on this Mac/)).toBeDefined();
    expect(screen.queryByText(/Settings › Shell & security/)).toBeNull();
    fireEvent.click(await screen.findByText("Set up sandbox"));
    await waitFor(() => expect(setUp).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText("Setup was cancelled at the administrator prompt.")
    ).toBeDefined();
  });

  it("offers the setup again when a ready sandbox keeps local servers out of reach", async () => {
    const closed = status({
      platform: "win32",
      helper: "srt-win",
      ready: true,
      reason: null,
      remediation: null,
      canSetUp: true,
      loopbackClosed: true
    });
    const setUp = vi
      .fn()
      .mockResolvedValue({ status: { ...closed, loopbackClosed: false }, cancelled: false });
    render(
      <OsSandboxStatusRow
        mode="light"
        actions={{ load: vi.fn().mockResolvedValue(closed), setUp }}
      />
    );

    expect(await screen.findByText(/Windows sandbox is active/)).toBeDefined();
    expect(screen.getByText(/cannot reach servers running on this computer/)).toBeDefined();
    expect(screen.queryByText("Recheck")).toBeNull();
    fireEvent.click(screen.getByText("Allow local servers"));
    await waitFor(() => expect(setUp).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText("Allow local servers")).toBeNull());
    expect(screen.queryByText(/cannot reach servers/)).toBeNull();
  });

  it("stays hidden when the sandbox is off", async () => {
    const load = vi.fn().mockResolvedValue(status({ mode: "off", required: false }));
    const { container } = render(
      <OsSandboxStatusRow mode="light" actions={{ load, setUp: vi.fn() }} />
    );
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});
