// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const invoke = vi.fn();
  const channels: Array<{ onmessage: ((frame: unknown) => void) | null }> = [];
  class Channel {
    onmessage: ((frame: unknown) => void) | null = null;
    constructor() {
      channels.push(this as unknown as (typeof channels)[number]);
    }
    send() {}
  }
  return { invoke, channels, Channel };
});

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke, Channel: mocks.Channel }));

import { createTauriTransport, isTauriRuntime } from "./tauri-transport.js";

beforeEach(() => {
  mocks.invoke.mockReset();
  mocks.channels.length = 0;
});

describe("createTauriTransport", () => {
  it("connects over the native command and forwards channel frames", async () => {
    const info = {
      connectionId: "c1",
      runtimeInstanceId: "rt",
      buildHash: "bh",
      protocolVersion: 1,
      ownership: "owned"
    };
    mocks.invoke.mockResolvedValue(info);
    const events: Array<{
      connectionId: string;
      deliveryIndex: number;
      kind: string;
      data: unknown;
    }> = [];
    const transport = createTauriTransport();
    const result = await transport.connect("/ws", "code", (event) => events.push(event));
    expect(result).toEqual(info);
    expect(mocks.invoke).toHaveBeenCalledWith("connect_runtime", {
      workspaceRoot: "/ws",
      surfaceMode: "code",
      uiLocale: "en",
      // The zone schedules run in goes with the connection; the shell has it before the upgrade.
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      channel: expect.anything()
    });
    const channel = mocks.channels[0]!;
    channel.onmessage?.({
      type: "event",
      connectionId: "c1",
      deliveryIndex: 0,
      kind: "state",
      data: { a: 1 }
    });
    expect(events).toEqual([
      { connectionId: "c1", deliveryIndex: 0, kind: "state", data: { a: 1 } }
    ]);
  });

  it("forwards native loss reasons without restamping them", async () => {
    const info = {
      connectionId: "c1",
      runtimeInstanceId: "rt",
      buildHash: "bh",
      protocolVersion: 1,
      ownership: "owned"
    };
    mocks.invoke.mockResolvedValue(info);
    const losses: unknown[] = [];
    const transport = createTauriTransport();
    await transport.connect(
      "/ws",
      "code",
      () => {},
      (loss) => losses.push(loss)
    );
    mocks.channels[0]!.onmessage?.({
      type: "loss",
      connectionId: "c1",
      reason: "socket-closed",
      detail: "peer closed"
    });
    expect(losses).toEqual([
      { connectionId: "c1", reason: "socket-closed", detail: "peer closed" }
    ]);
  });

  it("returns envelopes and converts invocation failures to transport errors", async () => {
    mocks.invoke.mockResolvedValueOnce({ id: "r1", result: { success: true } });
    const transport = createTauriTransport();
    const ok = await transport.execute("c1", { id: "r1", method: "cancel" });
    expect(ok.ok).toBe(true);

    mocks.invoke.mockRejectedValueOnce(new Error("bridge refused"));
    const failed = await transport.execute("c1", { id: "r2", method: "cancel" });
    expect(failed).toEqual({ ok: false, body: null, transportError: "bridge refused" });
  });

  it("cancels the request in flight natively when its signal aborts, and not after it answered", async () => {
    const transport = createTauriTransport();
    let fail: (error: Error) => void = () => undefined;
    mocks.invoke.mockImplementation((command: string) =>
      command === "execute_runtime_action"
        ? new Promise((_resolve, reject) => {
            fail = reject;
          })
        : Promise.resolve(true)
    );
    const controller = new AbortController();
    const pending = transport.execute(
      "c1",
      { id: "req-7", method: "requestDesignAction" },
      {
        signal: controller.signal
      }
    );
    controller.abort();
    expect(mocks.invoke).toHaveBeenCalledWith("cancel_runtime_action", { requestId: "req-7" });
    fail(new Error("the request was cancelled"));
    expect(await pending).toEqual({
      ok: false,
      body: null,
      transportError: "the request was cancelled"
    });

    mocks.invoke.mockReset();
    mocks.invoke.mockResolvedValue({ id: "req-8", result: {} });
    const later = new AbortController();
    await transport.execute("c1", { id: "req-8", method: "cancel" }, { signal: later.signal });
    later.abort();
    expect(mocks.invoke).not.toHaveBeenCalledWith("cancel_runtime_action", expect.anything());
  });

  it("disconnects through the native command", async () => {
    mocks.invoke.mockResolvedValue(undefined);
    await createTauriTransport().disconnect("c1");
    expect(mocks.invoke).toHaveBeenCalledWith("disconnect_runtime", { connectionId: "c1" });
  });

  it("detects the Tauri runtime marker", () => {
    expect(isTauriRuntime()).toBe(false);
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    expect(isTauriRuntime()).toBe(true);
    delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });
});
