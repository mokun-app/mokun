// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SandboxSetupNotice, needsSandboxSetup } from "./SandboxSetupNotice.js";
import type { OsSandboxStatusView } from "../../domain/settings-extras.js";

function status(overrides: Partial<OsSandboxStatusView> = {}): OsSandboxStatusView {
  return {
    platform: "win32",
    helper: "srt-win",
    mode: "require",
    required: true,
    ready: false,
    reason: "The sandbox account is not provisioned.",
    remediation: null,
    canSetUp: true,
    loopbackClosed: false,
    ...overrides
  };
}

afterEach(cleanup);

describe("SandboxSetupNotice", () => {
  it("offers the one-time setup in place and reports a cancelled prompt", async () => {
    const setUp = vi.fn().mockResolvedValue({ status: status(), cancelled: true });
    render(
      <SandboxSetupNotice
        mode="light"
        connectionId="conn-1"
        load={vi.fn().mockResolvedValue(status())}
        setUp={setUp}
      />
    );

    expect(await screen.findByText("One-time setup for commands")).toBeDefined();
    expect(screen.getByText(/covers every project/)).toBeDefined();
    fireEvent.click(screen.getByText("Set up now"));
    await waitFor(() => expect(setUp).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/cancelled at the administrator prompt/)).toBeDefined();
  });

  it("goes away once the setup succeeded", async () => {
    const setUp = vi.fn().mockResolvedValue({
      status: status({ ready: true, canSetUp: false, reason: null }),
      cancelled: false
    });
    render(
      <SandboxSetupNotice
        mode="dark"
        connectionId="conn-1"
        load={vi.fn().mockResolvedValue(status())}
        setUp={setUp}
      />
    );
    fireEvent.click(await screen.findByText("Set up now"));
    await waitFor(() => expect(screen.queryByText("One-time setup for commands")).toBeNull());
  });

  it("waits for a connection before it asks the runtime", () => {
    const load = vi.fn().mockResolvedValue(status());
    render(<SandboxSetupNotice mode="light" connectionId={null} load={load} setUp={vi.fn()} />);
    expect(load).not.toHaveBeenCalled();
  });

  it("stays out of the way where no setup is needed or offered", () => {
    expect(needsSandboxSetup(status())).toBe(true);
    expect(needsSandboxSetup(status({ ready: true, canSetUp: false }))).toBe(false);
    expect(needsSandboxSetup(status({ mode: "off" }))).toBe(false);
    // A machine that is set up but whose session failed: setup again would not help.
    expect(needsSandboxSetup(status({ canSetUp: false }))).toBe(false);
    expect(
      needsSandboxSetup(status({ platform: "darwin", helper: "sandbox-exec", canSetUp: false }))
    ).toBe(false);
    expect(needsSandboxSetup(null)).toBe(false);
  });
});
