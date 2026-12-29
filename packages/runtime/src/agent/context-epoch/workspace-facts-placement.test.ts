import { describe, expect, it } from "vitest";

import { chatWorkspaceSummaryHead } from "../../chat/chat-workspace-summary.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { PAGE_DRAFTING_RULE } from "../../design/page-drafting-rule.js";
import { AgentEventEmitter } from "../events.js";
import { HistoryManager } from "../orchestrator/history/history-manager.js";
import { AmbientInputStore } from "./ambient-inputs.js";
import { createContextEpochController, type ContextEpochController } from "./controller.js";
import { createDefaultContextSourceRegistry } from "./default-registry.js";
import type { ContextEpochEnvInput } from "./ambient-inputs.js";

const designSummary = (projectName: string): string =>
  chatWorkspaceSummaryHead({
    projectName,
    projectSummary: "A page for an invented bakery",
    memoryEnabled: false,
    design: { outputType: "website" }
  }).join("\n");

const chatEnv = (workspaceSummary: string): ContextEpochEnvInput => ({
  workspaceSummary,
  cwd: "/tmp/demo",
  surface: "chat"
});

function setup(workspaceSummary = designSummary("Bakery")) {
  const inputs = new AmbientInputStore();
  inputs.set({ now: () => new Date("2026-08-07T12:00:00Z"), env: chatEnv(workspaceSummary) });
  const controller = createContextEpochController(createDefaultContextSourceRegistry(inputs));
  const history = new HistoryManager(
    "test",
    new AgentEventEmitter(),
    {} as never,
    async (role) => ({ role, modelId: "test-model", source: "default" as const }),
    10_000
  );
  return { inputs, controller, history };
}

const textsOf = (history: HistoryManager): string[] =>
  history.getHistory().map((message) => String(message.content));

const blocksIn = (texts: string[]): string[] =>
  texts.filter((text) => text.includes("[CHAT STORAGE]\n[MOKUN_CHAT_MODE]"));

const work = (turns: number): ProviderMessage[] =>
  Array.from({ length: turns * 2 }, (_, i) => ({
    role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: `step ${i} ${"x".repeat(400)}`
  }));

/** What `restateSessionContextOf` does after every structural rewrite. */
async function restate(controller: ContextEpochController, history: HistoryManager) {
  controller.restateHistoryValues();
  await controller.admitAtBoundary(history);
}

describe("the workspace facts outside the system prompt", () => {
  for (const [name, cut] of [
    [
      "a compaction",
      async (history: HistoryManager, controller: ContextEpochController) => {
        const result = await history.maybeCompactHistory("main", 1, {
          trigger: "overflow",
          force: true,
          tokenPressure: true,
          bypassEpochGate: true,
          keepRecentTurns: 4
        });
        expect(result.compacted).toBe(true);
        controller.requestEpochReplace();
      }
    ],
    [
      "the overflow hard cut",
      async (history: HistoryManager) =>
        history.retainRecentMessagesForPayload("overflow", 6, { minMessages: 4 })
    ]
  ] as const) {
    it(`stand complete in a design chat after ${name}, before any delta`, async () => {
      const { inputs, controller, history } = setup();
      await controller.admitAtBoundary(history);
      for (const message of work(20)) history.addMessage(message);

      await cut(history, controller);
      expect(blocksIn(textsOf(history))).toEqual([]);
      await restate(controller, history);

      const [block, ...more] = blocksIn(textsOf(history));
      expect(more).toEqual([]);
      expect(block).toContain(PAGE_DRAFTING_RULE);
      expect(controller.getBaseline()).not.toContain("MOKUN_CHAT_MODE");

      inputs.set({ env: chatEnv(designSummary("Bakery and café")) });
      await controller.admitAtBoundary(history);
      const texts = textsOf(history);
      const delta = texts.findIndex((text) => text.includes("apply this delta"));
      expect(delta).toBeGreaterThan(texts.indexOf(block!));
    });
  }

  it("are told once in a chat whose stored baseline still carries them", async () => {
    const summary = designSummary("Bakery");
    const stored = {
      schemaVersion: 2,
      epochId: "ctx-epoch-stored",
      baseline: `CHAT STORAGE:\n${summary}`,
      snapshot: { values: { "mokun/env": chatEnv(summary) } },
      opening: { notices: ["[CURRENT DATE] an earlier day"], values: {} }
    };
    const first = setup(summary);
    expect(first.controller.hydrateFromPersisted(stored)).toBe(true);
    await first.controller.admitAtBoundary(first.history);
    await restate(first.controller, first.history);
    expect(first.controller.getBaseline()).toBe(stored.baseline);
    expect(blocksIn(textsOf(first.history))).toEqual([]);

    // Saved by this build and opened again: still known to stand in the baseline.
    const again = setup(summary);
    again.controller.hydrateFromPersisted(first.controller.toPersistedState());
    await again.controller.admitAtBoundary(again.history);
    expect(blocksIn(textsOf(again.history))).toEqual([]);

    // A compaction opens a new epoch: the block leaves the baseline and is told.
    again.controller.requestEpochReplace();
    await restate(again.controller, again.history);
    expect(again.controller.getBaseline()).not.toContain("CHAT STORAGE");
    expect(blocksIn(textsOf(again.history))).toHaveLength(1);
  });
});
