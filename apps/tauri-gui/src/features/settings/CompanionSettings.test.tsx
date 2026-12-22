// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { COMPANION_POLL_MS, CompanionSettings, companionStatusText } from "./CompanionSettings.js";
import {
  readCompanionStatus,
  type CompanionBridge,
  type CompanionStatus
} from "../../infrastructure/tauri/companion-bridge.js";

const STOPPED: CompanionStatus = {
  enabled: false,
  port: 8790,
  allowNetwork: false,
  phase: "stopped",
  listeningPort: null,
  bindHost: null,
  endpoints: [],
  pairing: null,
  devices: [],
  allowCodeChats: true,
  error: null,
  recent: []
};

const RUNNING_LOOPBACK: CompanionStatus = {
  ...STOPPED,
  enabled: true,
  phase: "running",
  listeningPort: 8790,
  bindHost: "127.0.0.1",
  endpoints: [{ label: "This computer", url: "https://127.0.0.1:8790" }]
};

const PHONE = { id: "dev-1", name: "Anna's phone", lastSeenAt: Date.UTC(2026, 8, 6, 17) };

const RUNNING_NETWORK: CompanionStatus = {
  ...RUNNING_LOOPBACK,
  allowNetwork: true,
  bindHost: "0.0.0.0",
  endpoints: [
    { label: "LAN", url: "https://192.168.1.9:8790" },
    { label: "Network", url: "https://100.101.1.2:8790" }
  ],
  pairing: { qr: { size: 21, path: "M0 0h7v1h-7z" }, expiresAt: Date.now() + 5 * 60_000 },
  devices: [PHONE],
  recent: [
    {
      kind: "ws_connect",
      remote: "192.168.1.20",
      at: Date.UTC(2026, 8, 6, 18),
      device: PHONE.name
    },
    {
      kind: "approval",
      remote: "192.168.1.20",
      at: Date.UTC(2026, 8, 6, 18, 5),
      device: PHONE.name,
      detail: "resolvePermission allowed"
    }
  ]
};

function bridge(initial: CompanionStatus, overrides: Partial<CompanionBridge> = {}) {
  const impl: CompanionBridge = {
    status: vi.fn(async () => initial),
    setEnabled: vi.fn(async (enabled: boolean) =>
      enabled ? RUNNING_LOOPBACK : { ...STOPPED, enabled: false }
    ),
    setPort: vi.fn(async (port: number) => ({ ...initial, port })),
    setNetworkAccess: vi.fn(async (allow: boolean) => (allow ? RUNNING_NETWORK : RUNNING_LOOPBACK)),
    setAllowCodeChats: vi.fn(async (allow: boolean) => ({ ...initial, allowCodeChats: allow })),
    newPairing: vi.fn(async () => RUNNING_NETWORK),
    revokeDevice: vi.fn(async () => ({ ...RUNNING_NETWORK, devices: [] })),
    revokeAll: vi.fn(async () => ({ ...RUNNING_NETWORK, devices: [] })),
    copyPairingLink: vi.fn(async () => {}),
    ...overrides
  };
  return impl;
}

/** A promise the test settles itself, to put two native answers in a chosen order. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CompanionSettings", () => {
  it("is honestly unavailable outside the desktop shell", () => {
    render(<CompanionSettings mode="light" bridge={null} platform="linux" />);
    const toggle = screen.getByRole("switch", {
      name: "Allow companion app"
    }) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/unavailable in this browser preview/i)).toBeTruthy();
  });

  it("is off by default and starts the listener only on explicit enable", async () => {
    const native = bridge(STOPPED);
    render(<CompanionSettings mode="light" bridge={native} platform="linux" />);
    const toggle = (await screen.findByRole("switch", {
      name: "Allow companion app"
    })) as HTMLButtonElement;
    await waitFor(() => expect(toggle.disabled).toBe(false));
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText("Paired devices")).toBeNull();
    expect(native.setEnabled).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    expect(native.setEnabled).toHaveBeenCalledWith(true);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("Running on port 8790")
    );
  });

  it("shows a loopback listener as this-computer-only, without a pairing QR", async () => {
    render(<CompanionSettings mode="light" bridge={bridge(RUNNING_LOOPBACK)} platform="linux" />);
    await screen.findByText("https://127.0.0.1:8790");
    expect(screen.getByText(/Listening on this Mac only/)).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Pairing QR code" })).toBeNull();
    const network = screen.getByRole("switch", {
      name: "Allow connections from other devices"
    }) as HTMLButtonElement;
    expect(network.getAttribute("aria-checked")).toBe("false");
  });

  it("lets a running listener turn code chats from the phone off and names this PC on Windows", async () => {
    const native = bridge(RUNNING_LOOPBACK);
    render(<CompanionSettings mode="light" bridge={native} platform="windows" />);
    const codeChats = await screen.findByRole("switch", {
      name: "Allow code chats from your phone"
    });
    expect(screen.getByText(/starts that project on this PC\./)).toBeTruthy();
    expect(codeChats.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(codeChats);
    expect(native.setAllowCodeChats).toHaveBeenCalledWith(false);
  });

  it("renders endpoints, the expiring code, devices and approvals after the network opt-in", async () => {
    const native = bridge(RUNNING_LOOPBACK);
    render(<CompanionSettings mode="dark" bridge={native} platform="windows" />);
    const network = await screen.findByRole("switch", {
      name: "Allow connections from other devices"
    });
    fireEvent.click(network);
    expect(native.setNetworkAccess).toHaveBeenCalledWith(true);
    await screen.findByText("https://192.168.1.9:8790");
    expect(screen.getByText("https://100.101.1.2:8790")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Pairing QR code" })).toBeTruthy();
    expect(screen.getByText(/The code works once and expires in [45]:\d\d\./)).toBeTruthy();
    expect(screen.getByText("Anna's phone")).toBeTruthy();
    expect(screen.getByText(/Last seen/)).toBeTruthy();
    expect(screen.getByText(/Windows Firewall may ask/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Recent connections" }));
    expect(screen.getByText("approved")).toBeTruthy();
    expect(screen.getByText("resolvePermission allowed")).toBeTruthy();
  });

  it("asks for a fresh code on open and again once the device list changes", async () => {
    const native = bridge(RUNNING_NETWORK);
    render(<CompanionSettings mode="light" bridge={native} platform="linux" />);
    await waitFor(() => expect(native.newPairing).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: "New code" }));
    await waitFor(() => expect(native.newPairing).toHaveBeenCalledTimes(2));
  });

  it("shows an expired code as expired, without a QR", async () => {
    const expired = {
      ...RUNNING_NETWORK,
      pairing: { qr: { size: 21, path: "M0 0h7v1h-7z" }, expiresAt: Date.now() - 1000 }
    };
    const native = bridge(expired, { newPairing: vi.fn(async () => expired) });
    render(<CompanionSettings mode="light" bridge={native} platform="linux" />);
    await screen.findByText(/The code has expired/);
    expect(screen.queryByRole("img", { name: "Pairing QR code" })).toBeNull();
    expect(screen.getByRole("button", { name: "New code" })).toBeTruthy();
  });

  it("copies the pairing link through the native bridge without rendering it", async () => {
    const native = bridge(RUNNING_NETWORK);
    const { container } = render(
      <CompanionSettings mode="light" bridge={native} platform="linux" />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Copy pairing link" }));
    expect(native.copyPairingLink).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toMatch(/mokun-companion:|[0-9a-f]{16,}/);
    expect(screen.getByText(/allow TCP 8790/)).toBeTruthy();
  });

  it("revokes one phone or all of them, and has no token rotation left", async () => {
    const native = bridge(RUNNING_NETWORK, { revokeDevice: vi.fn(async () => RUNNING_NETWORK) });
    render(<CompanionSettings mode="light" bridge={native} platform="linux" />);
    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    expect(native.revokeDevice).toHaveBeenCalledWith("dev-1");
    fireEvent.click(await screen.findByRole("button", { name: "Revoke all devices" }));
    expect(native.revokeAll).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Rotate Token/)).toBeNull();
  });

  it("surfaces runtime errors", async () => {
    const native = bridge(RUNNING_NETWORK, {
      revokeAll: vi.fn(async () => ({
        ...STOPPED,
        enabled: true,
        error: "Port 8790 is already in use on this Mac."
      }))
    });
    render(<CompanionSettings mode="light" bridge={native} platform="linux" />);
    fireEvent.click(await screen.findByRole("button", { name: "Revoke all devices" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already in use");
    expect(screen.getByRole("status").textContent).toContain("Not running");
  });

  it("edits the port only while stopped and validates the range", async () => {
    const native = bridge({ ...STOPPED, enabled: true });
    render(<CompanionSettings mode="light" bridge={native} platform="linux" />);
    const field = (await screen.findByLabelText("Companion port")) as HTMLButtonElement;
    await waitFor(() => expect(field.value).toBe("8790"));
    fireEvent.change(field, { target: { value: "80" } });
    fireEvent.blur(field);
    expect(native.setPort).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("1024");
    fireEvent.change(field, { target: { value: "9100" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(native.setPort).toHaveBeenCalledWith(9100);
  });

  it("polls status while visible and stops on unmount", async () => {
    vi.useFakeTimers();
    const native = bridge(STOPPED);
    const { unmount } = render(<CompanionSettings mode="light" bridge={native} platform="linux" />);
    await vi.advanceTimersByTimeAsync(3000);
    const calls = vi.mocked(native.status).mock.calls.length;
    expect(calls).toBeGreaterThanOrEqual(2);
    unmount();
    await vi.advanceTimersByTimeAsync(9000);
    expect(vi.mocked(native.status).mock.calls.length).toBe(calls);
  });
});

describe("CompanionSettings answers that arrive late", () => {
  const PORT_CONFLICT: CompanionStatus = {
    ...STOPPED,
    enabled: true,
    error: "Port 8790 is already in use on this Mac."
  };

  /** Opens the pane on a paired listener with `overrides` for the reads under test. */
  async function openPane(overrides: Partial<CompanionBridge>): Promise<void> {
    vi.useFakeTimers();
    const native = bridge(RUNNING_NETWORK, {
      revokeAll: vi.fn(async () => PORT_CONFLICT),
      ...overrides
    });
    render(<CompanionSettings mode="light" bridge={native} platform="linux" />);
    await act(() => vi.advanceTimersByTimeAsync(0));
  }

  const revokeAll = (): void => {
    fireEvent.click(screen.getByRole("button", { name: "Revoke all devices" }));
  };

  const expectPortConflict = (): void => {
    expect(screen.getByRole("alert").textContent).toContain("already in use");
    expect(screen.getByRole("status").textContent).toContain("Not running");
    expect(screen.queryByText(PHONE.name)).toBeNull();
  };

  it("drops a poll answer requested before the action", async () => {
    const poll = deferred<CompanionStatus>();
    const status = vi.fn(() => poll.promise).mockResolvedValueOnce(RUNNING_NETWORK);
    await openPane({ status });
    await act(() => vi.advanceTimersByTimeAsync(COMPANION_POLL_MS));
    expect(status).toHaveBeenCalledTimes(2);

    await act(async () => revokeAll());
    expectPortConflict();
    await act(async () => poll.resolve(RUNNING_NETWORK));
    expectPortConflict();
  });

  it("drops a poll failure requested before the action", async () => {
    const poll = deferred<CompanionStatus>();
    const status = vi.fn(() => poll.promise).mockResolvedValueOnce(RUNNING_NETWORK);
    await openPane({ status });
    await act(() => vi.advanceTimersByTimeAsync(COMPANION_POLL_MS));

    await act(async () => revokeAll());
    await act(async () => poll.reject(new Error("The companion did not answer.")));
    expectPortConflict();
  });

  it("drops a pairing answer that lands together with the action's result", async () => {
    const pairing = deferred<CompanionStatus>();
    const revoked = deferred<CompanionStatus>();
    await openPane({
      newPairing: vi.fn(() => pairing.promise),
      revokeAll: vi.fn(() => revoked.promise)
    });

    revokeAll();
    await act(async () => {
      revoked.resolve(PORT_CONFLICT);
      pairing.resolve(RUNNING_NETWORK);
    });
    expectPortConflict();
  });

  it("drops a pairing answer once a newer code was requested", async () => {
    const first = deferred<CompanionStatus>();
    const second = deferred<CompanionStatus>();
    const unpaired: CompanionStatus = { ...RUNNING_NETWORK, devices: [] };
    const newPairing = vi.fn(() => second.promise).mockReturnValueOnce(first.promise);
    await openPane({
      status: vi.fn(async () => unpaired).mockResolvedValueOnce(RUNNING_NETWORK),
      newPairing
    });
    await act(() => vi.advanceTimersByTimeAsync(COMPANION_POLL_MS));
    expect(newPairing).toHaveBeenCalledTimes(2);

    await act(async () => first.resolve(RUNNING_NETWORK));
    expect(screen.queryByText(PHONE.name)).toBeNull();
    await act(async () => second.resolve({ ...unpaired, pairing: null }));
    expect(screen.queryByRole("img", { name: "Pairing QR code" })).toBeNull();
  });
});

describe("companion status projection", () => {
  it("labels phases like Swift", () => {
    expect(companionStatusText(null, false)).toBe("Not running");
    expect(companionStatusText(RUNNING_LOOPBACK, false)).toBe("Running on port 8790");
    expect(companionStatusText(STOPPED, true)).toBe("Starting…");
  });

  it("validates the native payload fail-closed", () => {
    expect(readCompanionStatus(null)).toEqual(STOPPED);
    const parsed = readCompanionStatus({
      ...RUNNING_NETWORK,
      phase: "bogus",
      pairing: { qr: { size: 21, path: "<script>" }, expiresAt: 1 },
      devices: [{ name: "no id" }, { id: "d", name: "Spare phone", lastSeenAt: null }],
      endpoints: [{ label: "LAN" }, { label: "LAN", url: "https://x:1" }],
      recent: [{ kind: "ws_connect" }]
    });
    expect(parsed.phase).toBe("stopped");
    expect(parsed.pairing).toBeNull();
    expect(parsed.endpoints).toEqual([{ label: "LAN", url: "https://x:1" }]);
    expect(parsed.devices).toEqual([{ id: "d", name: "Spare phone", lastSeenAt: null }]);
    expect(parsed.recent).toEqual([]);
  });
});
