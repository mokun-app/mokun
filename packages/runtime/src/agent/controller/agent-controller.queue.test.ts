import { describe, expect, it, vi } from "vitest";

import { AgentController } from "./agent-controller.js";
import { AgentStore } from "../store/agent-store.js";
import {
  normalizeComposerQueueItem,
  resolveComposerSendDisposition
} from "../composer/composer-queue.js";
import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const chunk = (content: string): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: { content }, finish_reason: null }]
});
const finish = (): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
});

/** A gateway whose FIRST stream waits for `release()`; later ones answer at once. */
function gatedController() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const prompts: string[] = [];
  const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
  const controller = new AgentController(store, {
    gateway: {
      async *streamChatCompletion(request: {
        messages: Array<{ role: string; content?: unknown }>;
      }) {
        const lastUser = [...request.messages].reverse().find((m) => m.role === "user");
        prompts.push(String(lastUser?.content ?? ""));
        if (prompts.length === 1) await gate;
        yield chunk("Done.");
        yield finish();
      }
    } as never,
    selectionStore: {
      getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
    } as never,
    workspaceRoot: makeTempDirSync("mokun-controller-queue-"),
    getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
    docsyncManager: {} as never,
    executeBuiltinTool: async () => ""
  });
  return { store, controller, prompts, release };
}

/**
 * Polls until `predicate` holds. The test timeout is the only bound: a cold
 * first request takes seconds on a loaded runner.
 */
async function until(predicate: () => boolean): Promise<void> {
  while (!predicate()) await new Promise((resolve) => setTimeout(resolve, 5));
}

describe("AgentController composer queue", () => {
  it("Stop leaves queued items queued — nothing starts by itself", async () => {
    const { store, controller, prompts, release } = gatedController();
    const run = controller.sendComposer("Start the dev server");
    await until(() => prompts.length === 1);
    controller.enqueueComposerFollowUp(normalizeComposerQueueItem({ text: "then run tests" })!);
    controller.enqueueComposerFollowUp(normalizeComposerQueueItem({ text: "and lint" })!);

    controller.cancel();
    release();
    await run;
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(prompts).toHaveLength(1);
    expect(store.getState().composerQueue?.map((item) => item.text)).toEqual([
      "then run tests",
      "and lint"
    ]);
  });

  it("reports each queued item's own phase and settle, by id", async () => {
    const { controller, prompts, release } = gatedController();
    const run = controller.sendComposer("Start the dev server");
    await until(() => prompts.length === 1);
    const first = normalizeComposerQueueItem({ text: "then run tests" })!;
    const second = normalizeComposerQueueItem({ text: "and lint" })!;
    controller.enqueueComposerFollowUp(first);
    controller.enqueueComposerFollowUp(second);
    const phases: Array<[string, string, string]> = [];
    controller.flushItems.onSettled((id) =>
      phases.push([
        id,
        controller.flushItems.phase(first.id),
        controller.flushItems.phase(second.id)
      ])
    );
    expect([first.id, second.id].map((id) => controller.flushItems.phase(id))).toEqual([
      "queued",
      "queued"
    ]);
    expect(controller.flushItems.phase("never-queued")).toBe("gone");
    release();
    await run;
    await until(() => phases.length === 2);
    // Each settles in its own turn; the next item is still queued while the first settles.
    expect(phases).toEqual([
      [first.id, "gone", "queued"],
      [second.id, "gone", "gone"]
    ]);
  });

  it("a run that settles normally sends the queue in order", async () => {
    const { store, controller, prompts, release } = gatedController();
    const run = controller.sendComposer("Start the dev server");
    await until(() => prompts.length === 1);
    controller.enqueueComposerFollowUp(normalizeComposerQueueItem({ text: "then run tests" })!);
    controller.enqueueComposerFollowUp(normalizeComposerQueueItem({ text: "and lint" })!);
    release();
    await run;
    await until(() => prompts.length === 3 && !store.getState().generating);
    expect(prompts.slice(1).map((p) => p.trim())).toEqual(["then run tests", "and lint"]);
  });

  it("steering while idle sends THAT item now, not the FIFO head", async () => {
    const { store, controller } = gatedController();
    const first = normalizeComposerQueueItem({ text: "first" })!;
    const second = normalizeComposerQueueItem({ text: "second", imageAttachmentIds: [] })!;
    store.setState((prev) => ({ ...prev, composerQueue: [first, second] }));
    const send = vi.spyOn(controller, "sendComposer").mockResolvedValue(undefined);

    expect(controller.steerComposerQueue(second.id).ok).toBe(true);
    await until(() => send.mock.calls.length === 1);

    expect(send.mock.calls[0]![0]).toBe("second");
    expect(store.getState().composerQueue?.map((item) => item.text)).toEqual(["first"]);
  });

  it("refuses to steer a slash command into a running agent", async () => {
    const { store, controller, prompts, release } = gatedController();
    const run = controller.sendComposer("Start the dev server");
    await until(() => prompts.length === 1);
    const command = normalizeComposerQueueItem({ text: "/compact" })!;
    controller.enqueueComposerFollowUp(command);
    expect(store.getState().composerQueue?.[0]?.steerable).toBe(false);
    expect(controller.steerComposerQueue(command.id)).toEqual({
      ok: false,
      reason: "command_after_run"
    });
    controller.cancel();
    release();
    await run;
  });

  it("refuses to steer a follow-up that carries the run's untrusted input", async () => {
    const { store, controller, prompts, release } = gatedController();
    const run = controller.sendComposer("Start the dev server");
    await until(() => prompts.length === 1);
    const tainted = normalizeComposerQueueItem({
      text: "summarise the ticket",
      untrustedInput: { text: "ticket body from outside" }
    })!;
    controller.enqueueComposerFollowUp(tainted);
    expect(store.getState().composerQueue?.[0]?.steerable).toBe(false);
    expect(controller.steerComposerQueue(tainted.id)).toEqual({
      ok: false,
      reason: "untrusted_input_after_run"
    });
    controller.cancel();
    release();
    await run;
  });

  it("keeps a queued message queued when its attachments cannot be resolved", async () => {
    const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
    const controller = new AgentController(store, {
      gateway: {} as never,
      selectionStore: {
        getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
      } as never,
      workspaceRoot: makeTempDirSync("mokun-controller-queue-"),
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
      docsyncManager: {} as never,
      executeBuiltinTool: async () => "",
      attachments: {
        resolve: async () => {
          throw new Error("attachment store offline");
        },
        releaseRun: async () => undefined
      } as never
    });
    const send = vi.spyOn(controller, "sendComposer").mockResolvedValue(undefined);
    const item = normalizeComposerQueueItem({
      text: "look at this",
      imageAttachmentIds: ["img-1"]
    })!;
    store.setState((prev) => ({ ...prev, composerQueue: [item] }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await controller.flushComposerQueue();

    expect(send).not.toHaveBeenCalled();
    expect(store.getState().composerQueue?.map((queued) => queued.text)).toEqual(["look at this"]);
  });
  it("queues a send while a flush is still preparing its message", async () => {
    const store = new AgentStore({ activeModel: "test", providerHealth: "healthy" });
    let finishResolve!: () => void;
    const resolving = new Promise<void>((resolve) => (finishResolve = resolve));
    const controller = new AgentController(store, {
      gateway: {} as never,
      selectionStore: {
        getModelForRole: async (role: string) => ({ role, modelId: "test", source: "default" })
      } as never,
      workspaceRoot: makeTempDirSync("mokun-controller-queue-"),
      getWorkspaceSummary: () => "[MOKUN_CHAT_MODE]\nchat project",
      docsyncManager: {} as never,
      executeBuiltinTool: async () => "",
      attachments: {
        resolve: async () => {
          await resolving;
          return { images: [], documents: [], missing: [] };
        },
        releaseRun: async () => undefined
      } as never
    });
    vi.spyOn(controller, "sendComposer").mockResolvedValue(undefined);
    const item = normalizeComposerQueueItem({ text: "queued", imageAttachmentIds: ["img-1"] })!;
    store.setState((prev) => ({ ...prev, composerQueue: [item] }));

    const dispositionNow = () => resolveComposerSendDisposition(store.getState().generating);
    expect(dispositionNow()).toBe("send");
    const flush = controller.flushComposerQueue();
    expect(dispositionNow()).toBe("enqueue");
    finishResolve();
    await flush;
    // The send never admitted the message (it is mocked), so the mark is released.
    expect(dispositionNow()).toBe("send");
  });

  it("puts a queued message back when the send fails before admitting it", async () => {
    const { store, controller } = gatedController();
    const item = normalizeComposerQueueItem({ text: "queued" })!;
    store.setState((prev) => ({ ...prev, composerQueue: [item] }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(controller, "sendComposer").mockRejectedValue(new Error("attachment prep failed"));

    await controller.flushComposerQueue();

    expect(store.getState().composerQueue?.map((queued) => queued.text)).toEqual(["queued"]);
  });

  it("drops a queued message that the send admitted before failing", async () => {
    const { store, controller } = gatedController();
    const item = normalizeComposerQueueItem({ text: "queued" })!;
    store.setState((prev) => ({ ...prev, composerQueue: [item] }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(controller, "sendComposer").mockImplementation(async () => {
      // Admission bumps the controller epoch (see `sendComposerImpl`).
      (controller as unknown as { session: { epoch: number } }).session.epoch += 1;
      throw new Error("run crashed");
    });

    await controller.flushComposerQueue();

    expect(store.getState().composerQueue ?? []).toEqual([]);
  });
});
