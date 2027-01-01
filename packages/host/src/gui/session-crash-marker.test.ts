import { afterEach, describe, expect, it, vi } from "vitest";

import { loadSession } from "@mokun/runtime";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
});

function boot() {
  const gateway = new GatedGateway(() => ({ content: "done" }));
  const fixture = createSessionHostFixture(gateway);
  fixtures.push(fixture);
  return { ctx: fixture.ctx, gateway };
}

const newestNotice = (sessionId: string) => loadSession(sessionId)?.messages.at(-1)?.noticeKind;

describe("quitting during an answer", () => {
  it("leaves the chat saying it was cut off, so it can be continued", async () => {
    const { ctx, gateway } = boot();
    const { sessionId } = ctx;
    gateway.hold("alpha");
    void ctx.agentController.sendComposer("alpha question");
    await vi.waitFor(() => expect(gateway.requests.length).toBeGreaterThan(0));

    ctx.sessionHost.shutdown();

    expect(newestNotice(sessionId)).toBe("run_interrupted");
  });

  it("says nothing in a chat whose answer was finished", async () => {
    const { ctx } = boot();
    const { sessionId } = ctx;
    await ctx.agentController.sendComposer("alpha question");

    ctx.sessionHost.shutdown();

    expect(newestNotice(sessionId)).toBeUndefined();
  });
});
