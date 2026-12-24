import { describe, expect, it, vi } from "vitest";

import { AgentStore } from "../../agent/store/agent-store.js";
import { enqueuePermissionAsk } from "../../agent/permission/permission-ask-queue.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleInteractionAction } from "./interaction-processor.js";

function park(store: AgentStore, extra: { modeOnly?: boolean; batch?: { toolCallIds: string[] } }) {
  const resolve = vi.fn();
  enqueuePermissionAsk(store, {
    entry: {
      toolCallId: "m1",
      toolName: "workspace_move",
      reason: "move a to b",
      ...extra,
      resolve
    }
  });
  return resolve;
}

function resolvePermission(store: AgentStore, params: Record<string, unknown>) {
  return handleInteractionAction(
    { deps: { store } as unknown as IpcServerDeps },
    "resolvePermission",
    {
      allowed: true,
      toolCallId: "m1",
      ...params
    }
  );
}

describe("resolvePermission: allow edits in this chat", () => {
  it("approves the ask and switches only this chat to accept-edits", async () => {
    const store = new AgentStore();
    const other = new AgentStore();
    store.setState((prev) => ({ ...prev, approvalMode: "ask" }));
    other.setState((prev) => ({ ...prev, approvalMode: "ask" }));
    const resolve = park(store, { modeOnly: true });
    await resolvePermission(store, { rememberMode: "accept-edits" });
    expect(resolve).toHaveBeenCalledWith({ allowed: true });
    expect(store.getState().approvalMode).toBe("accept-edits");
    expect(other.getState().approvalMode).toBe("ask");
  });

  it("answers a group question by its first id", async () => {
    const store = new AgentStore();
    const resolve = park(store, { modeOnly: true, batch: { toolCallIds: ["m1", "m2", "m3"] } });
    const result = await resolvePermission(store, {});
    expect(result).toEqual({ handled: true, result: { success: true } });
    expect(resolve).toHaveBeenCalledWith({ allowed: true });
  });

  it("ignores the mode when the ask did not offer it", async () => {
    const store = new AgentStore();
    store.setState((prev) => ({ ...prev, approvalMode: "ask" }));
    const resolve = park(store, {});
    await resolvePermission(store, { rememberMode: "accept-edits" });
    expect(resolve).toHaveBeenCalledWith({ allowed: true });
    expect(store.getState().approvalMode).toBe("ask");
  });

  it("never switches the mode on a deny, and only to accept-edits", async () => {
    const store = new AgentStore();
    store.setState((prev) => ({ ...prev, approvalMode: "ask" }));
    park(store, { modeOnly: true });
    await resolvePermission(store, { allowed: false, rememberMode: "accept-edits" });
    expect(store.getState().approvalMode).toBe("ask");

    const full = new AgentStore();
    full.setState((prev) => ({ ...prev, approvalMode: "ask" }));
    park(full, { modeOnly: true });
    await resolvePermission(full, { rememberMode: "full-auto" });
    expect(full.getState().approvalMode).toBe("ask");
  });
});
