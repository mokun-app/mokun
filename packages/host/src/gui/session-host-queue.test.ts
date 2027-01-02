import { afterEach, describe, expect, it } from "vitest";
import { loadSession } from "@mokun/runtime";

import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture,
  userText
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
});

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 3_000 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(condition()).toBe(true);
}

/** A chat that answers "alpha" while "beta" waits, left for a new chat. */
async function leftWithQueue() {
  const gateway = new GatedGateway((request) => ({
    content: `reply to ${userText(request).includes("beta question") ? "beta" : "alpha"}`
  }));
  const fixture = createSessionHostFixture(gateway);
  fixtures.push(fixture);
  const { ctx } = fixture;
  const chat = ctx.sessionId;
  const controller = ctx.agentController;
  gateway.hold("alpha");
  const run = controller.sendComposer("alpha question");
  await until(() => ctx.store.getState().generating);
  controller.enqueueComposerFollowUp({
    id: "q1",
    text: "beta question",
    queuedAt: 1,
    steerable: true
  });
  ctx.doCreateSession();
  return { ctx, gateway, chat, controller, run };
}

// Real controllers: the first submit of a worker warms the intent embeddings.
describe("a chat left while a message waits", { timeout: 60_000 }, () => {
  it("sends it, then saves both answers and is released", async () => {
    const { ctx, gateway, chat, run } = await leftWithQueue();
    gateway.release("alpha");
    await run;
    await until(() => ctx.sessionHost.get(chat) === undefined);
    const saved = loadSession(chat)?.messages.map((message) => message.text);
    expect(saved).toEqual(
      expect.arrayContaining(["alpha question", "reply to alpha", "beta question", "reply to beta"])
    );
  });

  it("keeps the message after a stop until it is taken back", async () => {
    const { ctx, chat, controller, run } = await leftWithQueue();
    controller.cancel();
    await run;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(ctx.sessionHost.get(chat)?.store.getState().composerQueue).toHaveLength(1);
    controller.clearComposerQueue("q1");
    await until(() => ctx.sessionHost.get(chat) === undefined);
  });
});
