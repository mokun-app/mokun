import { describe, expect, it } from "vitest";
import { INITIAL_CONNECTION_STORE, connectionTransition } from "./runtime-connection-store.js";
import type { RuntimeConnectionInfo } from "@mokun/runtime/ipc/browser";

function info(connectionId = "conn-1"): RuntimeConnectionInfo {
  return {
    connectionId,
    runtimeInstanceId: "rt-1",
    buildHash: "abc",
    protocolVersion: 1,
    ownership: "owned"
  };
}

describe("connectionTransition", () => {
  it("walks idle → connecting → ready and projects the active connection", () => {
    let state = connectionTransition(INITIAL_CONNECTION_STORE, { type: "connectStarted" });
    expect(state.lifecycle.state).toBe("connecting");
    state = connectionTransition(state, { type: "connected", info: info() });
    expect(state.lifecycle).toEqual({ state: "ready", info: info() });
    expect(state.activeConnectionId).toBe("conn-1");
    expect(state.lastTransition).toBe("connected");
  });

  it("holds single-flight: no parallel connect from connecting/ready", () => {
    const connecting = connectionTransition(INITIAL_CONNECTION_STORE, { type: "connectStarted" });
    expect(connectionTransition(connecting, { type: "connectStarted" })).toBe(connecting);
    expect(connectionTransition(connecting, { type: "reconnectRequested" })).toBe(connecting);
    const ready = connectionTransition(connecting, { type: "connected", info: info() });
    expect(connectionTransition(ready, { type: "connectStarted" })).toBe(ready);
    expect(connectionTransition(ready, { type: "reconnectRequested" })).toBe(ready);
  });

  it("degrades on invalidation and keeps last-known info for the lifecycle owner", () => {
    const ready = connectionTransition(
      connectionTransition(INITIAL_CONNECTION_STORE, { type: "connectStarted" }),
      { type: "connected", info: info() }
    );
    const degraded = connectionTransition(ready, {
      type: "streamInvalidated",
      connectionId: "conn-1",
      reason: "frame-gap"
    });
    expect(degraded.lifecycle).toEqual({ state: "degraded", info: info(), reason: "frame-gap" });
    expect(degraded.lastTransition).toBe("streamInvalidated:frame-gap");
    // RuntimeClient turns this transition into its single reconnect attempt.
    expect(degraded.lifecycle.state).toBe("degraded");
  });

  it("reconnects only on explicit request and adopts the new connection", () => {
    const ready = connectionTransition(
      connectionTransition(INITIAL_CONNECTION_STORE, { type: "connectStarted" }),
      { type: "connected", info: info() }
    );
    const degraded = connectionTransition(ready, {
      type: "transportLost",
      connectionId: "conn-1",
      reason: "socket-closed"
    });
    const reconnecting = connectionTransition(degraded, { type: "reconnectRequested" });
    expect(reconnecting.lifecycle).toEqual({
      state: "reconnecting",
      previousConnectionId: "conn-1"
    });
    expect(reconnecting.activeConnectionId).toBeNull();
    const reReady = connectionTransition(reconnecting, { type: "connected", info: info("conn-2") });
    expect(reReady.lifecycle).toEqual({ state: "ready", info: info("conn-2") });
    expect(reReady.activeConnectionId).toBe("conn-2");
  });

  it("rejects stale callbacks from a superseded connection", () => {
    const ready = connectionTransition(
      connectionTransition(INITIAL_CONNECTION_STORE, { type: "connectStarted" }),
      { type: "connected", info: info() }
    );
    // Invalidation for an unknown connection is ignored.
    expect(
      connectionTransition(ready, {
        type: "streamInvalidated",
        connectionId: "conn-9",
        reason: "frame-gap"
      })
    ).toBe(ready);
    // A different connection id adopting over ready is a parallel controller — reject.
    expect(connectionTransition(ready, { type: "connected", info: info("conn-9") })).toBe(ready);
    // Disconnect for an unknown connection is ignored.
    expect(connectionTransition(ready, { type: "disconnected", connectionId: "conn-9" })).toBe(
      ready
    );
  });

  it("fails a pending connect on transport loss and recovers via explicit retry", () => {
    const connecting = connectionTransition(INITIAL_CONNECTION_STORE, { type: "connectStarted" });
    // Single-flight: any loss signal while connecting belongs to that attempt.
    const failed = connectionTransition(connecting, {
      type: "transportLost",
      connectionId: "no-conn",
      reason: "refused"
    });
    expect(failed.lifecycle).toEqual({ state: "failed", message: "refused" });
    const failedAfterStart = connectionTransition(
      connectionTransition(INITIAL_CONNECTION_STORE, { type: "connectStarted" }),
      { type: "connectFailed", message: "sidecar exited" }
    );
    expect(failedAfterStart.lifecycle).toEqual({ state: "failed", message: "sidecar exited" });
    const retry = connectionTransition(failedAfterStart, { type: "reconnectRequested" });
    expect(retry.lifecycle.state).toBe("reconnecting");
  });

  it("closes on disconnect and allows a fresh connect afterwards", () => {
    const ready = connectionTransition(
      connectionTransition(INITIAL_CONNECTION_STORE, { type: "connectStarted" }),
      { type: "connected", info: info() }
    );
    const closed = connectionTransition(ready, { type: "disconnected", connectionId: "conn-1" });
    expect(closed.lifecycle).toEqual({ state: "stopped" });
    expect(closed.activeConnectionId).toBeNull();
    const again = connectionTransition(closed, { type: "connectStarted" });
    expect(again.lifecycle.state).toBe("connecting");
  });

  it("ignores late connected callbacks when nobody is waiting", () => {
    expect(
      connectionTransition(INITIAL_CONNECTION_STORE, { type: "connected", info: info() })
    ).toBe(INITIAL_CONNECTION_STORE);
  });
});
