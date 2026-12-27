import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { WsHeartbeat } from "./ws-heartbeat.js";
import { StateFrameBackpressure, STATE_FRAME_STUCK_EVICT_MS } from "./state-frame-backpressure.js";

function fakeSocket() {
  const ws = Object.assign(new EventEmitter(), {
    readyState: 1,
    bufferedAmount: 0,
    ping: vi.fn(),
    terminate: vi.fn(),
    send: vi.fn()
  });
  return ws;
}

describe("WsHeartbeat", () => {
  it("terminates a socket that missed the previous ping and keeps one that answered", () => {
    const heartbeat = new WsHeartbeat();
    const dead = fakeSocket();
    const alive = fakeSocket();
    heartbeat.attach(dead as unknown as WebSocket);
    heartbeat.attach(alive as unknown as WebSocket);
    heartbeat.sweep();
    alive.emit("pong");
    heartbeat.sweep();
    expect(dead.terminate).toHaveBeenCalledTimes(1);
    expect(alive.terminate).not.toHaveBeenCalled();
    expect(alive.ping).toHaveBeenCalledTimes(2);
  });
});

describe("WsHeartbeat.openCount", () => {
  it("counts a socket until it begins to close, not only until it is gone", () => {
    const heartbeat = new WsHeartbeat();
    const sockets = [fakeSocket(), fakeSocket()].map((ws) => Object.assign(ws, { OPEN: 1 }));
    for (const ws of sockets) heartbeat.attach(ws as unknown as WebSocket);
    expect(heartbeat.openCount()).toBe(2);
    sockets[0]!.readyState = 2;
    expect(heartbeat.openCount()).toBe(1);
    sockets[1]!.emit("close");
    expect(heartbeat.openCount()).toBe(0);
  });
});

describe("StateFrameBackpressure eviction", () => {
  it("terminates a client stuck over the high-water mark past the deadline", () => {
    vi.useFakeTimers();
    try {
      const bp = new StateFrameBackpressure(() => "baseline");
      const ws = fakeSocket();
      ws.bufferedAmount = Number.MAX_SAFE_INTEGER;
      bp.sendStateFrame(ws as unknown as WebSocket, "frame");
      vi.advanceTimersByTime(STATE_FRAME_STUCK_EVICT_MS + 1000);
      expect(ws.terminate).toHaveBeenCalledTimes(1);
      bp.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
