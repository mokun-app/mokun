// @vitest-environment jsdom
import type { JSX } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { OsSandboxStatusView } from "../../domain/settings-extras.js";
import { readShellSettings, type SandboxMode } from "../../domain/shell-security.js";
import { SandboxRow, useSandboxMachine } from "./SandboxRow.js";
import type { OsSandboxStatusActions } from "./shell-security-port.js";

function status(overrides: Partial<OsSandboxStatusView> = {}): OsSandboxStatusView {
  return {
    platform: "linux",
    helper: "bwrap",
    mode: "require",
    required: false,
    ready: false,
    reason: "bubblewrap (bwrap) is not installed.",
    remediation: "Install bubblewrap from your distribution, then Recheck.",
    canSetUp: false,
    loopbackClosed: false,
    ...overrides
  };
}

function Row(props: {
  actions: OsSandboxStatusActions;
  value?: SandboxMode;
  enforced?: boolean;
}): JSX.Element {
  const machine = useSandboxMachine(props.actions);
  return (
    <SandboxRow
      mode="light"
      platform="linux"
      settings={readShellSettings({ shellOsSandboxMode: props.value ?? "require" })}
      machine={machine}
      enforced={props.enforced === true}
      locked={false}
      isOwn={false}
      onFollowApp={vi.fn()}
      onChange={vi.fn()}
    />
  );
}

describe("SandboxRow", () => {
  it("explains a missing helper and measures again on demand", async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce(status())
      .mockResolvedValueOnce(status({ ready: true, reason: null, remediation: null }));
    render(<Row actions={{ load, setUp: vi.fn() }} />);
    expect(await screen.findByText("bubblewrap (bwrap) is not installed.")).toBeTruthy();
    expect(screen.getByText(/Install bubblewrap/)).toBeTruthy();
    expect(screen.queryByText("Set up sandbox")).toBeNull();
    fireEvent.click(screen.getByText("Recheck"));
    await waitFor(() => expect(load).toHaveBeenLastCalledWith(true));
    await waitFor(() => expect(screen.queryByText("Recheck")).toBeNull());
  });

  it("offers the one-time setup instead of its instructions and reports a cancelled prompt", async () => {
    const pending = status({ platform: "win32", helper: "srt-win", canSetUp: true });
    const setUp = vi.fn().mockResolvedValue({ status: pending, cancelled: true });
    render(<Row actions={{ load: vi.fn().mockResolvedValue(pending), setUp }} />);
    fireEvent.click(await screen.findByText("Set up sandbox"));
    expect(screen.queryByText(/Install bubblewrap/)).toBeNull();
    await waitFor(() => expect(setUp).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText("Setup was cancelled at the administrator prompt.")
    ).toBeTruthy();
  });

  it("offers the setup again while a working sandbox keeps local servers out of reach", async () => {
    const closed = status({ ready: true, reason: null, canSetUp: true, loopbackClosed: true });
    const setUp = vi
      .fn()
      .mockResolvedValue({ status: { ...closed, loopbackClosed: false }, cancelled: false });
    render(<Row actions={{ load: vi.fn().mockResolvedValue(closed), setUp }} />);
    fireEvent.click(await screen.findByText("Allow local servers"));
    await waitFor(() => expect(screen.queryByText("Allow local servers")).toBeNull());
  });

  it("asks nothing of the computer while the sandbox is off", async () => {
    const load = vi.fn().mockResolvedValue(status());
    render(<Row value="off" actions={{ load, setUp: vi.fn() }} />);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(screen.queryByText("Recheck")).toBeNull();
  });

  it("locks the mode where the app allows no command outside the sandbox", async () => {
    render(
      <Row
        enforced
        actions={{ load: vi.fn().mockResolvedValue(status({ ready: true })), setUp: vi.fn() }}
      />
    );
    const picker = screen.getByRole("button", { name: /Sandbox/ }) as HTMLButtonElement;
    expect(picker.disabled).toBe(true);
  });
});
