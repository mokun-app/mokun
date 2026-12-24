import { afterAll, describe, expect, it } from "vitest";
import { rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { ProviderGateway } from "../../../provider/provider-types.js";
import { AgentOrchestrator } from "../../orchestrator.js";
import type { AnyAgentEvent } from "../../events.js";
import { resolveModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import { providerFailureRowPhrase } from "../../../provider/provider-errors.js";
import { renderBasePhrase } from "../../presentation/display-catalog/render-phrase.js";
import { submitModelProfile } from "./run-loop.js";

const WORKSPACE_ROOT = makeTempDirSync("mokun-run-loop-prelude-");
afterAll(() => rmSync(WORKSPACE_ROOT, { recursive: true, force: true }));

const gateway = {
  async *streamChatCompletion() {
    yield {
      choices: [
        {
          index: 0,
          delta: {
            content:
              "This is a complete direct answer with enough concrete detail to finish the chat turn cleanly."
          },
          finish_reason: null
        }
      ]
    };
    yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
  }
};

describe("run loop prelude failure", () => {
  it("settles the run like a loop failure so the next send is accepted", async () => {
    let modelCalls = 0;
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: WORKSPACE_ROOT,
      finalQaGateMode: "off",
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      responseMode: "chat",
      maxTurns: 2,
      modelForRole: async (role) => {
        modelCalls += 1;
        if (modelCalls === 1) throw new Error("model registry unavailable");
        return { role, modelId: "test", source: "default" as const };
      }
    });
    const events: AnyAgentEvent[] = [];
    orchestrator.on((event) => events.push(event));

    await expect(orchestrator.execute("first", undefined, "main")).rejects.toThrow(
      "model registry unavailable"
    );

    expect(orchestrator.status).toBe("error");
    expect(events.some((event) => event.type === "status" && event.status === "error")).toBe(true);
    expect(orchestrator.run.abortController).toBeNull();

    await expect(orchestrator.execute("second", undefined, "main")).resolves.toContain(
      "complete direct answer"
    );
    expect(orchestrator.status).toBe("closed");
  });
});

describe("submit model profile", () => {
  it("never borrows another model's cached profile", () => {
    const other = { ...resolveModelRuntimeProfile("other-model"), label: "other-cached" };
    const cache = new Map([["other-model", other]]);
    const profile = submitModelProfile(cache, "brand-new-served-model");
    expect(profile.label).not.toBe("other-cached");
    expect(profile.label).toBe(resolveModelRuntimeProfile("brand-new-served-model").label);
    expect(submitModelProfile(cache, "other-model")).toBe(other);
  });
});

describe("run that fails mid-answer", () => {
  it("keeps the streamed part on the client before it ends the turn", async () => {
    const failing = {
      async *streamChatCompletion() {
        yield {
          choices: [{ index: 0, delta: { content: "The first half of" }, finish_reason: null }]
        };
        throw new Error("model crashed");
      }
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: WORKSPACE_ROOT,
      finalQaGateMode: "off",
      gateway: failing as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      responseMode: "chat",
      maxTurns: 2,
      modelForRole: async (role) => ({ role, modelId: "test", source: "default" as const })
    });
    const events: AnyAgentEvent[] = [];
    orchestrator.on((event) => events.push(event));

    await expect(orchestrator.execute("tell me", undefined, "main")).rejects.toThrow(
      "model crashed"
    );

    const kinds = events.map((event) => event.type);
    const discard = events.find((event) => event.type === "turn_discarded");
    expect(discard).toBeDefined();
    // Rows cut off with the answer say why the provider failed; no code, so no notice.
    const failed = providerFailureRowPhrase(new Error("model crashed"));
    expect(discard).toMatchObject({ reason: renderBasePhrase(failed), copy: failed });
    expect(discard).not.toHaveProperty("audit");
    expect(kinds.indexOf("turn_discarded")).toBeLessThan(kinds.indexOf("turn_ended"));
  });
});

describe("run stopped while its stop hook runs", () => {
  it("returns at once but is not settled until the hook ends", async () => {
    let endHook = (): void => {};
    const orchestrator: AgentOrchestrator = new AgentOrchestrator({
      workspaceRoot: WORKSPACE_ROOT,
      finalQaGateMode: "off",
      gateway: gateway as unknown as ProviderGateway,
      systemPrompt: "system",
      tools: [],
      responseMode: "chat",
      maxTurns: 2,
      modelForRole: async (role) => ({ role, modelId: "test", source: "default" as const }),
      runStopHook: () =>
        new Promise<{ blocked: boolean }>((resolve) => {
          endHook = () => resolve({ blocked: false });
          setImmediate(() => orchestrator.cancel());
        })
    });

    await orchestrator.execute("first", undefined, "main");

    let settled = false;
    const waiting = orchestrator.whenCancelledRunSettled().then(() => {
      settled = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(settled).toBe(false);

    endHook();
    await waiting;
    expect(settled).toBe(true);
  });
});
