import { afterEach, describe, expect, it, vi } from "vitest";

import { resolveDeliverableFamily } from "../agent/task-harness/task-harness-deliverable-view.js";
import { scoreActClassSemantic } from "../agent/task-harness/task-harness-semantic.js";
import { maybeApplyHighRungAutoLocate } from "../agent/orchestrator/discovery-auto-locate.js";
import type { LoopTurnContext } from "../agent/orchestrator/loop-turn/loop-turn-context.js";
import { ExploreBudgetState } from "../agent/orchestrator/loop-turn/loop-turn-explore-state.js";
import { PROJECT_SEARCH_DEADLINE_MS } from "../project-knowledge/project-knowledge-types.js";
import { failOpenBounds } from "../utils/deadline.js";
import { opClass, resolveDeadline, type OpClass } from "../utils/learned-deadline.js";
import { EMBED_OVERLAY_DEADLINE_MS } from "./embedding-policy.js";

const hangingEmbed = () => new Promise<number[][]>(() => {});

/**
 * A local embedding model that is cold or stalled: the overlay must fall back
 * at its prior, and the class must remember the cut so the next wait is longer.
 */
async function expectsCutAtPrior(
  key: OpClass,
  priorMs: number,
  start: () => Promise<unknown>
): Promise<void> {
  vi.useFakeTimers();
  expect(resolveDeadline(key, failOpenBounds(priorMs))).toMatchObject({
    ms: priorMs,
    basis: "prior",
    samples: 0
  });
  const pending = start();
  await vi.advanceTimersByTimeAsync(priorMs);
  await pending;
  expect(resolveDeadline(key, failOpenBounds(priorMs))).toMatchObject({
    ms: 2 * priorMs,
    backoff: 1,
    samples: 1
  });
}

describe("embedding overlay deadlines", () => {
  afterEach(() => vi.useRealTimers());

  it("deliverable view", async () => {
    await expectsCutAtPrior(opClass("embed", "deliverable-view"), EMBED_OVERLAY_DEADLINE_MS, () =>
      resolveDeliverableFamily("Build a dashboard of the quarterly sales figures", hangingEmbed)
    );
  });

  it("act class", async () => {
    await expectsCutAtPrior(opClass("embed", "act-class"), EMBED_OVERLAY_DEADLINE_MS, () =>
      scoreActClassSemantic("Clicking the save button does nothing anymore.", hangingEmbed)
    );
  });

  it("high-rung auto-locate search", async () => {
    const loopCtx = {
      activeRecoveryMode: { requiredNextAction: "use_high_rung_discovery" },
      explore: new ExploreBudgetState(),
      userMessage: "find where the checkout total is computed",
      clearRecoveryMode: () => {}
    } as unknown as LoopTurnContext;
    await expectsCutAtPrior(
      opClass("search", "project-knowledge"),
      PROJECT_SEARCH_DEADLINE_MS,
      () =>
        maybeApplyHighRungAutoLocate({
          loopCtx,
          search: () => new Promise(() => {}),
          workspaceRoot: "/workspace",
          inject: () => {}
        })
    );
  });
});
