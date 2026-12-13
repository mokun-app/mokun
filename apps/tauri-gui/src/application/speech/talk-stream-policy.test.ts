import { describe, expect, it } from "vitest";
import {
  RECONNECT_GRACE_MS,
  endNoticeOf,
  isRetryableFailure,
  isStaleChunk,
  reconnectDelay,
  segmentKeyOfChunk,
  turnOfChunk
} from "./talk-stream-policy.js";

describe("chunk ids", () => {
  it("reads the turn, the segment and a read-aloud id", () => {
    expect(turnOfChunk("3.1.7")).toBe(3);
    expect(turnOfChunk("r.4")).toBeNull();
    expect(turnOfChunk("")).toBeNull();
    expect(segmentKeyOfChunk("3.1.7")).toBe("3.1");
    expect(segmentKeyOfChunk("r.4")).toBe("r.4");
  });

  it("calls audio stale up to the interrupted turn, never for read-aloud", () => {
    expect(isStaleChunk("2.0.1", 2)).toBe(true);
    expect(isStaleChunk("1.0.1", 2)).toBe(true);
    expect(isStaleChunk("3.0.0", 2)).toBe(false);
    expect(isStaleChunk("2.0.1", null)).toBe(false);
    expect(isStaleChunk("r.1", 5)).toBe(false);
  });
});

describe("reconnectDelay", () => {
  it("doubles the pause and stops before the grace window runs out", () => {
    expect(reconnectDelay(0, 0)).toBe(400);
    expect(reconnectDelay(1, 400)).toBe(800);
    expect(reconnectDelay(2, 1200)).toBe(1600);
    const spent = RECONNECT_GRACE_MS - 4_000;
    expect(reconnectDelay(3, spent)).toBeNull();
    expect(reconnectDelay(0, spent - 400)).toBe(400);
    expect(reconnectDelay(0, spent - 399)).toBeNull();
  });

  it("caps the doubling", () => {
    expect(reconnectDelay(50, 0)).toBeNull();
  });
});

describe("isRetryableFailure", () => {
  it("retries the network and a slot that is not free yet, not a missing stream", () => {
    expect(isRetryableFailure({ kind: "network" })).toBe(true);
    expect(isRetryableFailure({ kind: "status", status: 409 })).toBe(true);
    expect(isRetryableFailure({ kind: "status", status: 503 })).toBe(true);
    expect(isRetryableFailure({ kind: "status", status: 404 })).toBe(false);
    expect(isRetryableFailure({ kind: "status", status: 401 })).toBe(false);
    expect(isRetryableFailure({ kind: "invalid" })).toBe(false);
    expect(isRetryableFailure({ kind: "closed" })).toBe(false);
  });
});

describe("endNoticeOf", () => {
  it("is silent for endings the user asked for and names the others", () => {
    for (const reason of ["done", "stopped", "cancelled"]) expect(endNoticeOf(reason)).toBeNull();
    expect(endNoticeOf("idle")).toBe("idle");
    expect(endNoticeOf("overflow")).toBe("overflow");
    expect(endNoticeOf("unavailable")).toBe("unavailable");
    expect(endNoticeOf("failed")).toBe("unexpected");
    expect(endNoticeOf("client_disconnected")).toBe("unexpected");
  });
});
