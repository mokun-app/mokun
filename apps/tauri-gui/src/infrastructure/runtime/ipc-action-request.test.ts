import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  SESSION_SCOPED_METHODS,
  buildIpcActionRequest,
  envelopeSessionId
} from "./ipc-action-request.js";

describe("session-scoped action envelope", () => {
  it("mirrors the runtime contract exactly", () => {
    // contracts/ipc-session-scoped-methods.json is the runtime's
    // IPC_SESSION_SCOPED_METHODS. A method missing here would follow the
    // runtime's focus instead of the displayed chat; an extra one would be
    // routed for nothing.
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../../contracts/ipc-session-scoped-methods.json", import.meta.url),
        "utf8"
      )
    ) as { methods: string[] };
    expect([...SESSION_SCOPED_METHODS].sort()).toEqual([...contract.methods].sort());
    expect(new Set(contract.methods).size).toBe(contract.methods.length);
  });

  it("stamps the displayed chat on session-scoped methods only", () => {
    expect(buildIpcActionRequest("r1", "sendMessage", { text: "hi" }, "chat-b")).toEqual({
      id: "r1",
      method: "sendMessage",
      params: { text: "hi" },
      sessionId: "chat-b"
    });
    expect(buildIpcActionRequest("r2", "listSessions", undefined, "chat-b")).toEqual({
      id: "r2",
      method: "listSessions"
    });
    // switchSession names its target in params; the envelope stays focus-free.
    expect(buildIpcActionRequest("r3", "switchSession", { id: "x" }, "chat-b")).toEqual({
      id: "r3",
      method: "switchSession",
      params: { id: "x" }
    });
  });

  it("omits the field (never `undefined`) before a snapshot names the chat", () => {
    const request = buildIpcActionRequest("r4", "cancel", undefined, null);
    expect(request).toEqual({ id: "r4", method: "cancel" });
    expect(Object.keys(request)).toEqual(["id", "method"]);
    expect(envelopeSessionId("cancel", "")).toBeUndefined();
    expect(envelopeSessionId("attach", "chat-a")).toBe("chat-a");
  });
});
