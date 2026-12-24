import { describe, expect, it, vi } from "vitest";

import { AgentStore } from "../store/agent-store.js";
import {
  cancelAllPermissionAsks,
  completePermissionAsk,
  enqueuePermissionAsk,
  pendingPermissionQueueDepth
} from "./permission-ask-queue.js";

function makeEntry(id: string) {
  return {
    toolCallId: id,
    toolName: "mcp_wikipedia_search",
    reason: `approve ${id}`,
    resolve: vi.fn()
  };
}

describe("permission-ask-queue", () => {
  it("shows the first ask immediately and queues parallel waiters", () => {
    const store = new AgentStore();
    const first = makeEntry("a");
    const second = makeEntry("b");

    expect(enqueuePermissionAsk(store, { entry: first })).toBe(true);
    expect(store.getState().pendingPermission?.toolCallId).toBe("a");
    expect(enqueuePermissionAsk(store, { entry: second })).toBe(false);
    expect(store.getState().pendingPermission?.toolCallId).toBe("a");
    expect(pendingPermissionQueueDepth(store)).toBe(2);
  });

  it("promotes the next ask after allow without superseding queued tools", () => {
    const store = new AgentStore();
    const first = makeEntry("a");
    const second = makeEntry("b");

    enqueuePermissionAsk(store, { entry: first });
    enqueuePermissionAsk(store, { entry: second });

    completePermissionAsk(store, true);

    expect(first.resolve).toHaveBeenCalledWith({ allowed: true });
    expect(store.getState().pendingPermission?.toolCallId).toBe("b");
    expect(second.resolve).not.toHaveBeenCalled();
    expect(pendingPermissionQueueDepth(store)).toBe(1);
  });

  it("cancels every waiter on stop, not only the visible dialog", () => {
    const store = new AgentStore();
    const first = makeEntry("a");
    const second = makeEntry("b");
    const third = makeEntry("c");

    enqueuePermissionAsk(store, { entry: first });
    enqueuePermissionAsk(store, { entry: second });
    enqueuePermissionAsk(store, { entry: third });

    cancelAllPermissionAsks(store);

    expect(first.resolve).toHaveBeenCalledWith({ allowed: false, code: "cancelled" });
    expect(second.resolve).toHaveBeenCalledWith({ allowed: false, code: "cancelled" });
    expect(third.resolve).toHaveBeenCalledWith({ allowed: false, code: "cancelled" });
    expect(store.getState().pendingPermission).toBeUndefined();
    expect(pendingPermissionQueueDepth(store)).toBe(0);
  });
});
