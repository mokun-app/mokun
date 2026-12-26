import { afterEach, describe, expect, it, vi } from "vitest";

const reaped = vi.hoisted(() => vi.fn((_sessionId: string) => 0));
vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  endShellSessionWork: reaped
}));

import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  reaped.mockClear();
});

function boot(): SessionHostFixture {
  const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(fixture);
  return fixture;
}

describe("SessionHost.dispose — background shell tasks follow the conversation's end", () => {
  it("reaps a deleted conversation's tasks, live or not", () => {
    const { ctx } = boot();
    const live = ctx.doCreateSession().sessionId;
    ctx.sessionHost.dispose(live, { save: false });
    expect(reaped).toHaveBeenCalledWith(live);

    ctx.sessionHost.dispose("released-earlier", { save: false });
    expect(reaped).toHaveBeenCalledWith("released-earlier");
  });

  it("reaps on shutdown but not when an idle chat only leaves memory", () => {
    const { ctx } = boot();
    const chat = ctx.sessionId;
    ctx.sessionHost.dispose(chat, { save: true });
    expect(reaped).not.toHaveBeenCalled();

    ctx.sessionHost.dispose("other", { save: true, reason: "shutdown" });
    expect(reaped).toHaveBeenCalledWith("other");
  });
});
