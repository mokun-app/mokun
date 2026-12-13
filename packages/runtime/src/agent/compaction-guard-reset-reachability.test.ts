/**
 * Reachability for H1 in a real loop: a compaction really does reset the
 * counters that punish the re-read it demands.
 *
 * The audit could only show this on `LoopTurnContext` directly. The live attempt
 * failed for a fixture reason, not a logic one — the prompt budget was squeezed
 * to 6 000 tokens but the fixture files were far too small for the history to
 * reach the threshold at all (28 messages, no bridge, no retention marker). So
 * the missing piece is a fixture with genuinely large tool output, which is what
 * this test supplies: a read tool that returns ~40 kB per call.
 *
 * What is proven here: the callback chain `HistoryManager.onContextRemoved` →
 * `LoopTurnContext.noteContextRemoved` fires from inside a running submit, and
 * the guard counters on the live `LoopTurnContext` come back to zero. That is
 * the half the harness owns; whether a given model then re-reads is not a
 * harness contract.
 */
import { rm } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import { AgentOrchestrator } from "./orchestrator.js";
import type { ExploreBudgetState } from "./orchestrator/loop-turn-explore-state.js";
import type {
  ChatCompletionChunk,
  ProviderToolCall
} from "../provider/openai-compatible-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

function toolCallChunk(call: ProviderToolCall): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index: 0,
              id: call.id,
              type: "function",
              function: { name: call.function.name, arguments: call.function.arguments }
            }
          ]
        } as never,
        finish_reason: null
      }
    ]
  };
}

const finishChunk = (): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: {}, finish_reason: "stop" }]
});
const contentChunk = (content: string): ChatCompletionChunk => ({
  choices: [{ index: 0, delta: { content }, finish_reason: null }]
});

/**
 * Big enough that a handful of results blow past the prompt budget.
 *
 * Two fixture constraints learned the hard way:
 * - `resolveEffectivePromptBudget` floors the budget at MIN_PROMPT_BUDGET_TOKENS
 *   (8 192), so the configured 4 000 below is really 8 192 — pressure must cross
 *   THAT before the explore-budget guard starts blocking reads (~5 turns).
 * - Content must tokenize realistically. The old `"x".repeat(80)` lines were
 *   BPE-compressed to ~¼ of the tokens the char count suggests, and after the
 *   L19 budget-scaling fix the truncated results stayed under the floor forever.
 */
const BIG_RESULT = Array.from(
  { length: 500 },
  (_, i) =>
    `export const record${i} = { id: ${i}, name: "widget-${i}", state: "pending", weight: ${(i * 7) % 101} };`
).join("\n");

describe("compaction resets the guard counters, in a running loop (H1)", () => {
  it("fires onContextRemoved and clears the re-read counters", async () => {
    const workspaceRoot = await makeTempDir("mokun-h1-");
    let turn = 0;
    const READS = 10;

    const gateway = {
      async *streamChatCompletion() {
        if (turn < READS) {
          const id = `read-${turn}`;
          turn++;
          yield toolCallChunk({
            id,
            type: "function",
            function: {
              name: "workspace_read",
              arguments: JSON.stringify({ path: `src/big-${id}.ts` })
            }
          });
          yield finishChunk();
          return;
        }
        yield contentChunk("Read everything.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator({
      gateway: gateway as never,
      systemPrompt: "system",
      workspaceRoot,
      tools: [
        {
          name: "workspace_read",
          description: "read",
          execute: async () => BIG_RESULT
        }
      ],
      // Small enough that the large results force the ladder to act.
      compactionThreshold: 4_000,
      getMaxPromptTokens: () => 4_000,
      maxTurns: READS + 3,
      modelForRole: async (role: string) => ({
        role,
        modelId: "main-model",
        source: "default" as const
      }),
      responseMode: "code",
      enable_thinking: false,
      finalQaGateMode: "off" as const
    } as never);

    const removals: string[] = [];
    const countersAfterRemoval: Array<Record<string, number>> = [];
    // The orchestrator wires `onContextRemoved` during bootstrap; wrap it so the
    // production wiring stays under test rather than being replaced by it.
    const internals = orchestrator as unknown as {
      history: { onContextRemoved?: (event: { kind: string }) => void };
      run: {
        activeLoopCtx?: {
          explore: ExploreBudgetState;
          modifiedPathReadCounts: Map<string, number>;
        };
      };
    };
    const wired = internals.history.onContextRemoved;
    expect(wired, "bootstrap must have wired the callback").toBeTypeOf("function");
    internals.history.onContextRemoved = (event) => {
      const loopCtx = internals.run.activeLoopCtx;
      // Dirty every counter the compaction is supposed to forgive, so a reset
      // that silently stopped happening cannot pass by staying at zero.
      if (loopCtx) {
        loopCtx.explore.setTurns(7);
        loopCtx.modifiedPathReadCounts.set("src/a.ts", 4);
      }
      removals.push(event.kind);
      wired?.(event);
      if (loopCtx) {
        countersAfterRemoval.push({
          exploreOnlyTurns: loopCtx.explore.turns,
          modifiedPathReadCounts: loopCtx.modifiedPathReadCounts.size
        });
      }
    };

    try {
      await orchestrator.execute("Read every big file in src", undefined, "main");

      // The mechanism ran at all — the piece the live attempt never reached.
      expect(removals.length, "no compaction/retention fired").toBeGreaterThan(0);
      expect(removals.every((kind) => ["compaction", "retention"].includes(kind))).toBe(true);

      // …and every counter that punishes the re-read is back to zero, through
      // the production wiring rather than a direct call (audit H1).
      expect(countersAfterRemoval.length).toBeGreaterThan(0);
      for (const counters of countersAfterRemoval) {
        expect(counters).toEqual({
          exploreOnlyTurns: 0,
          modifiedPathReadCounts: 0
        });
      }
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  }, 60_000);
});
