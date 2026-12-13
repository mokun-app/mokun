import { afterEach, describe, expect, it } from "vitest";
import type { AppSettings, ChatCompletionRequest } from "@mokun/runtime";

import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
});

async function firstRequest(
  chatThinkingMode: AppSettings["chatThinkingMode"]
): Promise<ChatCompletionRequest> {
  const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(fixture);
  fixture.ctx.settings.chatThinkingMode = chatThinkingMode;
  await fixture.ctx.agentController.sendComposer("rename the helper");
  const request = fixture.gateway.requests[0];
  expect(request).toBeDefined();
  return request!;
}

describe("thinking setting on the code surface", () => {
  it("sends the selected level, the same as the chat surface", async () => {
    const off = await firstRequest("off");
    expect(off.enable_thinking).toBe(false);
    expect(off.reasoning_effort).toBeUndefined();

    const high = await firstRequest("high");
    expect(high.enable_thinking).toBe(true);
    expect(high.reasoning_effort).toBe("high");

    const auto = await firstRequest("auto");
    expect(auto.enable_thinking).not.toBe(false);
  });
});
