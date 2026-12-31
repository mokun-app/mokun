import { stripVTControlCharacters } from "node:util";

import { describe, expect, it, vi } from "vitest";

import type { ComposerQueueItemView } from "../../../tauri-gui/src/application/composer-queue.js";
import { settle, testHost, testPrompt } from "../test-support/host.js";
import { queueRows, type QueueActions } from "../ui/queue.js";
import { editLastQueued, openQueue, queueActions, steerNext } from "./queue.js";

const item = (id: string, extra: Partial<ComposerQueueItemView> = {}): ComposerQueueItemView => ({
  id,
  text: `Follow-up ${id}`,
  attachmentCount: 0,
  steerable: true,
  steerBlockedReason: null,
  steer: false,
  goal: false,
  queuedAt: 1,
  ...extra
});
const none: QueueActions = { steer: () => {}, edit: () => {}, remove: () => {}, all: () => {} };
const drawn = (queue: ComposerQueueItemView[], width = 90, enter = true) =>
  queueRows(queue, width, enter, none).map(({ text }) => stripVTControlCharacters(text));

describe("the queue above the prompt", () => {
  it("offers to send, edit and remove, and names the key while nothing is typed", () => {
    expect(drawn([item("a")])[0]).toMatch(/^Queued {2}Follow-up a .* ⏎ Send now {3}Edit {3}✕$/);
    expect(drawn([item("a")], 90, false)[0]).not.toContain("⏎");
  });

  it("puts each word's click where the word stands", () => {
    const clicked: string[] = [];
    const log = (name: string) => () => void clicked.push(name);
    const actions = { ...none, steer: log("send"), edit: log("edit"), remove: log("remove") };
    const [row] = queueRows([item("a")], 90, true, actions);
    const plain = stripVTControlCharacters(row!.text);
    for (const word of ["Send now", "Edit", "✕"]) {
      const x = plain.indexOf(word);
      row!.spots!.find(({ from, width }) => x >= from && x < from + width)!.click();
    }
    expect(clicked).toEqual(["send", "edit", "remove"]);
  });

  it("says what a message waits for that cannot go now, and gives enter to the next one", () => {
    const rows = drawn([item("a", { steer: true }), item("b", { steerable: false }), item("c")]);
    expect(rows[0]).toMatch(/^Queued · 3 {2}Follow-up a .*Runs after this step {3}✕$/);
    expect(rows[1]).toContain("Runs after the current task   Edit   ✕");
    expect(rows[2]).toContain("⏎ Send now");
  });

  it("counts what does not fit, and keeps the message readable on a narrow window", () => {
    expect(drawn(["a", "b", "c", "d", "e"].map((id) => item(id))).at(-1)).toContain("+2 more");
    const [narrow] = drawn([item("a")], 32);
    expect(narrow).toContain("Follow-up a");
    expect(narrow).toMatch(/✕$/);
  });
});

describe("acting on the queue", () => {
  it("sends the next message on enter, but not on the second half of a double press", () => {
    const old = testHost({}, { composerQueue: [item("a", { steer: true }), item("b")] });
    steerNext(old.app);
    expect(old.calls).toEqual([["steerComposerQueue", { id: "b" }]]);
    const fresh = testHost({}, { composerQueue: [item("a", { queuedAt: Date.now() })] });
    steerNext(fresh.app);
    expect(fresh.calls).toEqual([]);
  });

  it("keeps the list open after a key, so that escape closes it and not the run", async () => {
    const host = testHost({}, { composerQueue: [item("a"), item("b")] });
    openQueue(host.app);
    host.top().render(80);
    host.top().handleInput("\x04");
    await settle();
    expect(host.calls).toEqual([["clearComposerQueue", { id: "a" }]]);
    expect(host.boxes).toHaveLength(1);
  });

  it("changes the message queued last where it stands", async () => {
    const queue = [item("a"), item("b"), item("c", { steer: true })];
    const host = testHost({}, { composerQueue: queue });
    host.app.prompt = testPrompt(host.app);
    expect(editLastQueued(host.app)).toBe(true);
    expect(host.app.prompt.getExpandedText()).toBe("Follow-up b");
    await host.app.draft.editing!.submit("Follow-up b, shorter");
    host.app.endEdit();
    await vi.waitFor(() =>
      expect(host.calls).toEqual([
        ["updateComposerQueue", { id: "b", editing: true }],
        ["updateComposerQueue", { id: "b", text: "Follow-up b, shorter" }],
        ["updateComposerQueue", { id: "b", editing: false }]
      ])
    );
    expect(editLastQueued(testHost().app)).toBe(false);
  });

  it("gives the reason of a refusal in words", async () => {
    const refusal = { success: false, reason: "attachments_after_run" };
    const { app } = testHost({ steerComposerQueue: refusal });
    queueActions(app).steer(item("a"));
    await settle();
    expect(app.notice).toBe("Messages with attachments run after the current task.");
  });

  it("brings back what was being typed once an edit is over", () => {
    const { app } = testHost();
    let text = "half a thought";
    app.prompt = {
      getExpandedText: () => text,
      setText: (next: string) => void (text = next)
    } as typeof app.prompt;
    queueActions(app).edit(item("a"));
    expect(text).toBe("Follow-up a");
    app.endEdit();
    expect(text).toBe("half a thought");
  });
});
