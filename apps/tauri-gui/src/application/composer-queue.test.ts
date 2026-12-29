import { describe, expect, it } from "vitest";
import {
  EMPTY_COMPOSER_QUEUE,
  composerQueueSteerBlock,
  composerQueueSteerFailure,
  readComposerQueue,
  type ComposerQueueItemView
} from "./composer-queue.js";

function item(overrides: Partial<ComposerQueueItemView> = {}): ComposerQueueItemView {
  return {
    id: "q1",
    text: "hi",
    attachmentCount: 0,
    steerable: true,
    steerBlockedReason: null,
    steer: false,
    goal: false,
    queuedAt: 1,
    ...overrides
  };
}

describe("readComposerQueue", () => {
  it("decodes the FIFO array in order and counts attachments", () => {
    const queue = readComposerQueue([
      { id: "q1", text: "a", queuedAt: 1 },
      {
        id: "q2",
        text: "b",
        queuedAt: 2,
        imageAttachmentIds: ["i1", ""],
        documentAttachmentIds: ["d1"],
        goal: true,
        steer: true
      }
    ]);
    expect(queue).toEqual([
      item({ id: "q1", text: "a" }),
      item({ id: "q2", text: "b", queuedAt: 2, attachmentCount: 2, goal: true, steer: true })
    ]);
  });

  it("decodes the runtime steerable verdict (absent → true) and steerBlockedReason", () => {
    const queue = readComposerQueue([
      { id: "q1", text: "a", queuedAt: 1, steerable: true },
      { id: "q2", text: "b", queuedAt: 1, steerable: false },
      { id: "q3", text: "c", queuedAt: 1 },
      { id: "q4", text: "d", queuedAt: 1, steerBlockedReason: "Hook blocked it" },
      { id: "q5", text: "e", queuedAt: 1, steerBlockedReason: "  " }
    ]);
    expect(queue.map((entry) => [entry.id, entry.steerable, entry.steerBlockedReason])).toEqual([
      ["q1", true, null],
      ["q2", false, null],
      ["q3", true, null],
      ["q4", true, "Hook blocked it"],
      ["q5", true, null]
    ]);
    const previous = readComposerQueue([{ id: "q1", text: "a", queuedAt: 1 }]);
    expect(
      readComposerQueue([{ id: "q1", text: "a", queuedAt: 1, steerable: false }], previous)
    ).not.toBe(previous);
  });

  it("drops malformed rows (no id, non-object)", () => {
    expect(readComposerQueue([{ text: "no id" }, 7, null, { id: "q1", text: "ok" }])).toEqual([
      item({ id: "q1", text: "ok", queuedAt: 0 })
    ]);
  });

  it("tolerates legacy payloads: null/absent → [], object/string → one id-less item", () => {
    expect(readComposerQueue(null)).toBe(EMPTY_COMPOSER_QUEUE);
    expect(readComposerQueue(undefined)).toBe(EMPTY_COMPOSER_QUEUE);
    expect(readComposerQueue({ id: "ignored", text: "old", queuedAt: 3 })).toEqual([
      item({ id: null, text: "old", queuedAt: 3 })
    ]);
    expect(readComposerQueue("plain")).toEqual([item({ id: null, text: "plain", queuedAt: 0 })]);
  });

  it("keeps the previous reference when nothing changed", () => {
    const previous = readComposerQueue([{ id: "q1", text: "a", queuedAt: 1 }]);
    expect(readComposerQueue([{ id: "q1", text: "a", queuedAt: 1 }], previous)).toBe(previous);
    expect(readComposerQueue([{ id: "q1", text: "b", queuedAt: 1 }], previous)).not.toBe(previous);
    expect(readComposerQueue([], EMPTY_COMPOSER_QUEUE)).toBe(EMPTY_COMPOSER_QUEUE);
  });
});

describe("composerQueueSteerBlock", () => {
  it("follows the runtime verdict and blocks steering and legacy slots", () => {
    expect(composerQueueSteerBlock(item())).toBeNull();
    expect(composerQueueSteerBlock(item({ attachmentCount: 1 }))).toBeNull();
    expect(composerQueueSteerBlock(item({ steerable: false }))).toBe("after_run");
    expect(composerQueueSteerBlock(item({ steer: true }))).toBe("steering");
    expect(composerQueueSteerBlock(item({ id: null }))).toBe("unsupported");
  });

  it("maps runtime refusal reasons to copy", () => {
    for (const reason of [
      "attachments_after_run",
      "command_after_run",
      "goal_after_run",
      "mcp_servers_after_run"
    ]) {
      expect(composerQueueSteerFailure(reason)).toContain("after the current task");
    }
    expect(composerQueueSteerFailure("not_found")).toContain("left the queue");
    expect(composerQueueSteerFailure(undefined)).toBe("Could not send the message now.");
  });
});
