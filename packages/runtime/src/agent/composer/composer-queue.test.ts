import { describe, expect, it } from "vitest";
import {
  appendComposerQueue,
  isPassiveQueueItem,
  composerSteerBlocker,
  nextComposerQueueFlushItem,
  normalizeComposerQueueItem,
  requeueComposerQueueItem,
  removeComposerQueueItem,
  replaceComposerQueueItem,
  resolveComposerSendDisposition,
  shouldFlushComposerQueue,
  steerComposerQueueItem,
  takeSteeredComposerItems,
  unsteerComposerQueue,
  withComposerSteerability
} from "./composer-queue.js";

describe("composer-queue", () => {
  it("enqueues while generating and sends when idle", () => {
    expect(resolveComposerSendDisposition(true)).toBe("enqueue");
    expect(resolveComposerSendDisposition(false)).toBe("send");
  });

  it("rejects empty queue items", () => {
    expect(normalizeComposerQueueItem({ text: "   " })).toBeNull();
    expect(
      normalizeComposerQueueItem({
        text: "",
        imageAttachmentIds: ["img_1"]
      })
    ).toMatchObject({ text: "", imageAttachmentIds: ["img_1"] });
    expect(normalizeComposerQueueItem({ text: "", goal: true })).toMatchObject({
      text: "/goal",
      goal: true
    });
  });

  it("keeps another conversation's message plain text: no goal, command, MCP server or attachment", () => {
    const item = normalizeComposerQueueItem({
      text: "Please run the suite",
      goal: true,
      commandHint: { id: "compact" },
      chatMcpServers: ["files"],
      imageAttachmentIds: ["img_1"],
      documentAttachmentIds: ["doc_1"],
      steer: true,
      fromSession: { sessionId: "sess-peer", hop: 2 }
    });

    expect(item).toMatchObject({
      text: "Please run the suite",
      steer: true,
      steerable: true,
      fromSession: { sessionId: "sess-peer", hop: 2 }
    });
    for (const key of [
      "goal",
      "commandHint",
      "chatMcpServers",
      "imageAttachmentIds",
      "documentAttachmentIds"
    ]) {
      expect(item).not.toHaveProperty(key);
    }
    // A text-less foreign item with a goal pin is empty, not a pinned goal.
    expect(
      normalizeComposerQueueItem({
        text: " ",
        goal: true,
        fromSession: { sessionId: "sess-peer", hop: 1 }
      })
    ).toBeNull();
  });

  it("gives every item a distinct id", () => {
    const a = normalizeComposerQueueItem({ text: "a", now: 1 })!;
    const b = normalizeComposerQueueItem({ text: "b", now: 1 })!;
    expect(a.id).not.toBe(b.id);
  });

  it("appends FIFO — a second message never replaces the first", () => {
    const first = normalizeComposerQueueItem({ text: "first", now: 1 })!;
    const second = normalizeComposerQueueItem({ text: "second", now: 2 })!;
    const queue = appendComposerQueue(appendComposerQueue([], first), second);
    expect(queue.map((item) => item.text)).toEqual(["first", "second"]);
  });

  it("removes one item by id or clears all", () => {
    const a = normalizeComposerQueueItem({ text: "a" })!;
    const b = normalizeComposerQueueItem({ text: "b" })!;
    expect(removeComposerQueueItem([a, b], a.id)).toEqual([b]);
    expect(removeComposerQueueItem([a, b])).toEqual([]);
  });

  it("edits one item in place", () => {
    const a = normalizeComposerQueueItem({ text: "a" })!;
    const b = normalizeComposerQueueItem({ text: "b" })!;
    const edited = { ...a, text: "a2" };
    expect(replaceComposerQueueItem([a, b], edited).map((item) => item.text)).toEqual(["a2", "b"]);
  });

  it("steers text items and takes them in queue order, leaving the rest queued", () => {
    const a = normalizeComposerQueueItem({ text: "a" })!;
    const b = normalizeComposerQueueItem({ text: "b" })!;
    const c = normalizeComposerQueueItem({ text: "c" })!;
    let queue = [a, b, c];
    for (const id of [c.id, a.id]) {
      const result = steerComposerQueueItem(queue, id);
      expect(result.ok).toBe(true);
      if (result.ok) queue = result.queue;
    }
    const { steered, rest } = takeSteeredComposerItems(queue);
    expect(steered.map((item) => item.text)).toEqual(["a", "c"]);
    expect(rest.map((item) => item.text)).toEqual(["b"]);
  });

  it("refuses to steer unknown items and items with attachments", () => {
    const withImage = normalizeComposerQueueItem({ text: "x", imageAttachmentIds: ["img"] })!;
    expect(steerComposerQueueItem([withImage], withImage.id)).toEqual({
      ok: false,
      reason: "attachments_after_run"
    });
    expect(steerComposerQueueItem([withImage], "missing")).toEqual({
      ok: false,
      reason: "not_found"
    });
  });

  it("only plain text is steerable — commands, /goal and attachments run after the run", () => {
    expect(normalizeComposerQueueItem({ text: "use port 4000" })!.steerable).toBe(true);
    expect(normalizeComposerQueueItem({ text: "/path/to/file.ts is broken" })!.steerable).toBe(
      true
    );
    const cases: Array<[Parameters<typeof normalizeComposerQueueItem>[0], string]> = [
      [{ text: "/compact" }, "command_after_run"],
      [{ text: "/review the diff" }, "command_after_run"],
      [{ text: "/mcp__github__pr 12" }, "command_after_run"],
      [{ text: "/goal finish" }, "command_after_run"],
      [{ text: "summarize", commandHint: { id: "skill-x", source: "skill" } }, "command_after_run"],
      [{ text: "keep going", goal: true }, "goal_after_run"],
      [{ text: "look", imageAttachmentIds: ["img"] }, "attachments_after_run"],
      [{ text: "read", documentAttachmentIds: ["doc"] }, "attachments_after_run"]
    ];
    for (const [input, reason] of cases) {
      const item = normalizeComposerQueueItem(input)!;
      expect(item.steerable, input.text).toBe(false);
      expect(steerComposerQueueItem([item], item.id)).toEqual({ ok: false, reason });
    }
  });

  it("an item asking for an MCP server the run does not offer runs after the run", () => {
    const item = normalizeComposerQueueItem({ text: "check jira", chatMcpServers: ["jira"] })!;
    expect(composerSteerBlocker(item)).toBeUndefined();
    const active = { activeMcpServers: new Set(["github"]) };
    expect(withComposerSteerability(item, active).steerable).toBe(false);
    expect(steerComposerQueueItem([item], item.id, active)).toEqual({
      ok: false,
      reason: "mcp_servers_after_run"
    });
    expect(withComposerSteerability({ ...item, steer: true }, active).steer).toBeUndefined();
    const pinned = { activeMcpServers: new Set(["jira"]) };
    expect(withComposerSteerability(item, pinned)).toBe(item);
    expect(steerComposerQueueItem([item], item.id, pinned).ok).toBe(true);
  });

  it("a refused steer returns the item un-steered at its FIFO position with the reason", () => {
    const a = normalizeComposerQueueItem({ text: "a", now: 1 })!;
    const b = normalizeComposerQueueItem({ text: "b", now: 2, steer: true })!;
    const c = normalizeComposerQueueItem({ text: "c", now: 3 })!;
    const queue = requeueComposerQueueItem([a, c], b, "hook said no");
    expect(queue.map((item) => item.text)).toEqual(["a", "b", "c"]);
    expect(queue[1]).toMatchObject({ steerBlockedReason: "hook said no" });
    expect(queue[1]!.steer).toBeUndefined();
    // Steering again clears the old refusal.
    const again = steerComposerQueueItem(queue, b.id);
    expect(again.ok && again.queue[1]!.steerBlockedReason).toBeUndefined();
  });

  it("an idle flush sends the steered item, not the FIFO head", () => {
    const a = normalizeComposerQueueItem({ text: "a" })!;
    const b = normalizeComposerQueueItem({ text: "b" })!;
    expect(nextComposerQueueFlushItem([a, b], b.id)).toBe(b);
    expect(nextComposerQueueFlushItem([a, { ...b, steer: true }])?.id).toBe(b.id);
    expect(nextComposerQueueFlushItem([a, b])).toBe(a);
    expect(nextComposerQueueFlushItem([a, b], "gone")).toBe(a);
  });

  it("cancel turns pending steers back into send-after items", () => {
    const a = normalizeComposerQueueItem({ text: "a", steer: true })!;
    expect(unsteerComposerQueue([a])[0]!.steer).toBeUndefined();
  });

  it("cancel keeps the queue identity when nothing was steered (no forced frame)", () => {
    const queue = [normalizeComposerQueueItem({ text: "a" })!];
    expect(unsteerComposerQueue(queue)).toBe(queue);
    expect(unsteerComposerQueue(undefined)).toBeUndefined();
  });

  it("flushes only when idle with a pending item", () => {
    const item = normalizeComposerQueueItem({ text: "hi", now: 1 })!;
    expect(
      shouldFlushComposerQueue({ generating: true, queue: [item], flushInFlight: false })
    ).toBe(false);
    expect(shouldFlushComposerQueue({ generating: false, queue: [], flushInFlight: false })).toBe(
      false
    );
    expect(
      shouldFlushComposerQueue({ generating: false, queue: [item], flushInFlight: true })
    ).toBe(false);
    expect(
      shouldFlushComposerQueue({ generating: false, queue: [item], flushInFlight: false })
    ).toBe(true);
  });

  describe("an FYI from another session", () => {
    const fyi = normalizeComposerQueueItem({
      text: "Do not touch src/scene.js",
      steer: true,
      fromSession: { sessionId: "sess-a", intent: "inform", hop: 1 }
    })!;
    const ask = normalizeComposerQueueItem({
      text: "Run the tests",
      steer: true,
      fromSession: { sessionId: "sess-a", intent: "request", hop: 1 }
    })!;

    it("is passive: it alone never makes a flush start a run", () => {
      expect(isPassiveQueueItem(fyi)).toBe(true);
      expect(isPassiveQueueItem(ask)).toBe(false);
      expect(
        shouldFlushComposerQueue({ generating: false, queue: [fyi], flushInFlight: false })
      ).toBe(false);
      expect(
        shouldFlushComposerQueue({ generating: false, queue: [fyi, ask], flushInFlight: false })
      ).toBe(true);
      expect(nextComposerQueueFlushItem([fyi, ask])).toBe(ask);
      expect(nextComposerQueueFlushItem([fyi])).toBeUndefined();
    });

    it("stays steered when the run is stopped", () => {
      const [kept, unsteered] = unsteerComposerQueue([fyi, ask]);
      expect(kept?.steer).toBe(true);
      expect(unsteered?.steer).toBeUndefined();
    });
  });
});
