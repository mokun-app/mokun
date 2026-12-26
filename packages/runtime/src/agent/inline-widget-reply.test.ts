import { describe, expect, it, vi } from "vitest";

import { AgentStore } from "./store/agent-store.js";
import type { StoreMessage } from "../contracts/store-message.js";
import { ComposerAdmissionLedger } from "./composer/composer-admission-ledger.js";
import {
  inlineWidgetReplyAdmissionId,
  parseInlineWidgetReplyRequest,
  resolveInlineWidgetReply,
  withInlineWidgetChoice
} from "./inline-widget-reply.js";
import { handleInteractionAction } from "../ipc/processors/interaction-processor.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";

function widgetMessage(overrides: Partial<StoreMessage["inlineWidget"]> = {}): StoreMessage {
  return {
    id: "m-widget",
    order: 2,
    role: "tool",
    text: "Inline widget ready: Optionen",
    createdAt: 2,
    inlineWidget: {
      kind: "cards",
      title: "Optionen",
      items: [{ title: "A", reply: "Nimm Option A" }, { title: "B" }],
      replies: ["Zeig mir mehr"],
      ...overrides
    }
  } as StoreMessage;
}

describe("inline widget reply resolution", () => {
  it("parses exactly one target", () => {
    expect(parseInlineWidgetReplyRequest({ messageId: "m", item: 0 })).toEqual({
      messageId: "m",
      target: { item: 0 }
    });
    expect(parseInlineWidgetReplyRequest({ messageId: "m", reply: 1 })).toEqual({
      messageId: "m",
      target: { reply: 1 }
    });
    expect(parseInlineWidgetReplyRequest({ messageId: "m" })).toHaveProperty("error");
    expect(parseInlineWidgetReplyRequest({ messageId: "m", item: 0, reply: 0 })).toHaveProperty(
      "error"
    );
    expect(parseInlineWidgetReplyRequest({ messageId: "m", item: -1 })).toHaveProperty("error");
    expect(parseInlineWidgetReplyRequest({ item: 0 })).toHaveProperty("error");
  });

  it("words the reply from the stored widget only", () => {
    const messages = [widgetMessage()];
    expect(
      resolveInlineWidgetReply(messages, { messageId: "m-widget", target: { item: 0 } })
    ).toEqual({ ok: true, text: "Nimm Option A", alreadyChosen: false });
    expect(
      resolveInlineWidgetReply(messages, { messageId: "m-widget", target: { reply: 0 } })
    ).toEqual({ ok: true, text: "Zeig mir mehr", alreadyChosen: false });
    // An item without a reply, an index past the end, an unknown message.
    expect(
      resolveInlineWidgetReply(messages, { messageId: "m-widget", target: { item: 1 } }).ok
    ).toBe(false);
    expect(
      resolveInlineWidgetReply(messages, { messageId: "m-widget", target: { reply: 3 } }).ok
    ).toBe(false);
    expect(resolveInlineWidgetReply(messages, { messageId: "other", target: { item: 0 } }).ok).toBe(
      false
    );
  });

  it("answers once: the same target again is a duplicate, another one is refused", () => {
    const messages = [widgetMessage({ chosen: { item: 0 } })];
    expect(
      resolveInlineWidgetReply(messages, { messageId: "m-widget", target: { item: 0 } })
    ).toEqual({ ok: true, text: "Nimm Option A", alreadyChosen: true });
    expect(
      resolveInlineWidgetReply(messages, { messageId: "m-widget", target: { reply: 0 } })
    ).toEqual({ ok: false, error: "this widget was already answered" });
  });

  it("records the choice on a new message object and keeps the first choice", () => {
    const store = new AgentStore({ messages: [widgetMessage()] });
    const before = store.getState().messages[0];
    const next = withInlineWidgetChoice(store.getState(), {
      messageId: "m-widget",
      target: { reply: 0 }
    });
    expect(next.messages[0]).not.toBe(before);
    expect(next.messages[0]?.inlineWidget?.chosen).toEqual({ reply: 0 });
    const again = withInlineWidgetChoice(next, { messageId: "m-widget", target: { item: 0 } });
    expect(again).toBe(next);
  });

  it("keys the admission per target", () => {
    expect(inlineWidgetReplyAdmissionId({ messageId: "m", target: { item: 2 } })).toBe(
      "inline-widget:m:item-2"
    );
    expect(inlineWidgetReplyAdmissionId({ messageId: "m", target: { reply: 0 } })).toBe(
      "inline-widget:m:reply-0"
    );
  });
});

describe("chooseInlineWidgetReply", () => {
  function setup(generating = false) {
    const store = new AgentStore({ sessionId: "s1", generating, messages: [widgetMessage()] });
    const sendComposer = vi.fn(async () => undefined);
    const enqueueComposerFollowUp = vi.fn();
    const deps = {
      store,
      workspaceRoot: "/workspace",
      agentController: {
        sendComposer,
        enqueueComposerFollowUp,
        composerAdmissions: new ComposerAdmissionLedger()
      }
    } as unknown as IpcServerDeps;
    const choose = (params: unknown) =>
      handleInteractionAction({ deps }, "chooseInlineWidgetReply", params);
    return { store, sendComposer, enqueueComposerFollowUp, choose };
  }

  it("sends the stored reply as the user's message, once, and marks the widget", async () => {
    const { store, sendComposer, choose } = setup();
    const result = await choose({ messageId: "m-widget", item: 0 });
    expect(result).toEqual({ handled: true, result: { success: true, queued: false } });
    expect(sendComposer).toHaveBeenCalledWith("Nimm Option A", expect.any(Object));
    expect(store.getState().messages[0]?.inlineWidget?.chosen).toEqual({ item: 0 });
    // A double click or client retry is one message.
    await choose({ messageId: "m-widget", item: 0 });
    expect(sendComposer).toHaveBeenCalledOnce();
    // Another target after the answer is refused.
    const other = await choose({ messageId: "m-widget", reply: 0 });
    expect(other).toMatchObject({ result: { success: false } });
    expect(sendComposer).toHaveBeenCalledOnce();
  });

  it("queues the reply while a run is busy", async () => {
    const { sendComposer, enqueueComposerFollowUp, choose } = setup(true);
    const result = await choose({ messageId: "m-widget", reply: 0 });
    expect(result).toEqual({ handled: true, result: { success: true, queued: true } });
    expect(sendComposer).not.toHaveBeenCalled();
    expect(enqueueComposerFollowUp).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Zeig mir mehr" })
    );
  });

  it("refuses a target without reply text and leaves the widget open", async () => {
    const { store, sendComposer, choose } = setup();
    const result = await choose({ messageId: "m-widget", item: 1 });
    expect(result).toMatchObject({ handled: true, result: { success: false } });
    expect(sendComposer).not.toHaveBeenCalled();
    expect(store.getState().messages[0]?.inlineWidget?.chosen).toBeUndefined();
  });
});
