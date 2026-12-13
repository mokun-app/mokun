import { describe, expect, it } from "vitest";
import {
  classifyExecuteResult,
  decodeIpcResponse,
  decodeStreamEvent
} from "@mokun/runtime/ipc/browser";

describe("decodeIpcResponse", () => {
  it("accepts a minimal ok envelope", () => {
    expect(decodeIpcResponse({ id: "1", result: { success: true } })).toEqual({
      id: "1",
      result: { success: true }
    });
  });

  it("rejects missing ids and malformed errors", () => {
    expect(decodeIpcResponse({ result: 1 })).toBeNull();
    expect(decodeIpcResponse({ id: "1", error: { code: "x", message: "y" } })).toBeNull();
    expect(decodeIpcResponse(null)).toBeNull();
  });
});

describe("classifyExecuteResult", () => {
  it("distinguishes envelope errors from ok results", () => {
    expect(classifyExecuteResult({ id: "a", error: { code: 3, message: "bad" } })).toEqual({
      kind: "envelopeError",
      id: "a",
      code: 3,
      message: "bad"
    });
    expect(classifyExecuteResult({ id: "a", result: 1 }).kind).toBe("ok");
  });
});

describe("decodeStreamEvent", () => {
  it("ignores unknown event types observably", () => {
    expect(decodeStreamEvent("c1", 0, { type: "futureKind", data: {} })).toBeNull();
  });

  it("blocks state frames without payload instead of clearing the transcript", () => {
    expect(decodeStreamEvent("c1", 0, { type: "state" })).toBeNull();
    const event = decodeStreamEvent("c1", 7, { type: "statePatch", data: { foo: 1 } });
    expect(event?.deliveryIndex).toBe(7);
    expect(event?.kind).toBe("statePatch");
  });

  it("preserves flat notification frames without a data envelope", () => {
    const event = decodeStreamEvent("c1", 3, {
      type: "runtimeError",
      category: "provider",
      message: "reset",
      timestamp: 9
    });
    expect(event?.kind).toBe("runtimeError");
    expect(event?.data).toMatchObject({ category: "provider", message: "reset", timestamp: 9 });
  });
});
