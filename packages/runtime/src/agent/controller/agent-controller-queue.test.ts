import { describe, expect, it, vi } from "vitest";

import { AgentStore } from "../store/agent-store.js";
import { normalizeComposerQueueItem, withComposerQueueEditing } from "../composer-queue.js";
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

  describe("while the user changes the next message", () => {
    function held() {
      const built = build();
      const [first, second] = ["run the tests", "then lint"].map((text) =>
        normalizeComposerQueueItem({ text })!
      );
      built.queue.enqueueComposerFollowUp(first!);
      built.queue.enqueueComposerFollowUp(second!);
      built.queue.replaceComposerQueueItem(withComposerQueueEditing(first!, true));
      return { ...built, first: first!, second: second! };
    }

    it("sends nothing when a run ends, and the new text once it is saved", async () => {
      const { queue, send, ids, first, second } = held();
      await queue.flushComposerQueue();
      expect(send).not.toHaveBeenCalled();
      expect(ids()).toEqual([first.id, second.id]);
      queue.replaceComposerQueueItem({ ...first, text: "run only the unit tests" });
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith("run only the unit tests", expect.anything())
      );
    });

    it("sends it as it was when the edit is given up, and nothing no run left waiting", async () => {
      const { queue, send, first } = held();
      queue.replaceComposerQueueItem(withComposerQueueEditing(first, false));
      expect(send).not.toHaveBeenCalled();
      queue.replaceComposerQueueItem(withComposerQueueEditing(first, true));
      await queue.flushComposerQueue();
      queue.replaceComposerQueueItem(withComposerQueueEditing(first, false));
      await vi.waitFor(() => expect(send).toHaveBeenCalledWith("run the tests", expect.anything()));
    });

    it("sends it at once when the user says so", async () => {
      const { queue, send, first } = held();
      queue.steerComposerQueue(first.id);
      await vi.waitFor(() => expect(send).toHaveBeenCalledWith("run the tests", expect.anything()));
    });
  });
});
