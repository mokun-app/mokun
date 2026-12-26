import { describe, expect, it, vi } from "vitest";

import { AgentStore } from "../store/agent-store.js";
import { normalizeComposerQueueItem } from "../composer-queue.js";
import { ControllerComposerQueue } from "./agent-controller-queue.js";
import { ControllerSessionState } from "./agent-controller-session-state.js";

function build() {
  const store = new AgentStore({ activeModel: "test" });
  const send = vi.fn(async () => {});
  const queue = new ControllerComposerQueue({
    store,
    deps: { workspaceRoot: "/tmp/example" },
    session: new ControllerSessionState(),
    toolSurface: { taskEnabledMcpServers: new Set(), sessionComposerMcpPins: new Set() },
    stopCount: () => 0,
    send
  });
  const ids = (): string[] => (store.getState().composerQueue ?? []).map((item) => item.id);
  return { store, send, queue, ids };
}

describe("ControllerComposerQueue", () => {
  it("keeps follow-ups in order and removes one by id", () => {
    const { queue, ids } = build();
    const first = normalizeComposerQueueItem({ text: "run the tests" })!;
    const second = normalizeComposerQueueItem({ text: "then lint" })!;
    queue.enqueueComposerFollowUp(first);
    queue.enqueueComposerFollowUp(second);
    expect(ids()).toEqual([first.id, second.id]);
    queue.clearComposerQueue(first.id);
    expect(ids()).toEqual([second.id]);
  });

  it("sends an item steered while idle through the submit callback", async () => {
    const { queue, send, ids } = build();
    const item = normalizeComposerQueueItem({ text: "run the tests" })!;
    queue.enqueueComposerFollowUp(item);
    expect(queue.steerComposerQueue(item.id).ok).toBe(true);
    await vi.waitFor(() => expect(send).toHaveBeenCalledWith("run the tests", expect.anything()));
    expect(ids()).toEqual([]);
    expect(queue.steerComposerQueue("never-queued")).toEqual({ ok: false, reason: "not_found" });
  });
});
