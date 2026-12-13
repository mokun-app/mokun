/**
 * Pure views of the submit text that `detectTaskHarnessContext`
 * (greenfield-task-detection.ts, the snapshot owner) folds into
 * `TaskHarnessContext`: single-file intent, verification intent, deliverable
 * polarity, research-only, web intent and the initial run goal. Split out of the owner for
 * size only — consumers still read the snapshot, or these owner views through
 * greenfield-task-detection.ts when no snapshot exists yet.
 */

import type { ContrastiveEmbedFn } from "../embeddings/contrastive-match.js";
import { refineInvestigateGoal, resolveWebIntentSemantic } from "./task-harness-semantic.js";
import type {
  RunGoal,
  RunGoalSource,
  SubmitWebIntent,
  TaskHarnessContext,
  UserActClass
} from "./task-harness-types.js";

/** Web view of the submit — the overlay's (`resolveWebIntentSemantic`), any language. */
export async function resolveSubmitWebIntent(
  msg: string,
  embedTexts?: ContrastiveEmbedFn
): Promise<SubmitWebIntent> {
  return resolveWebIntentSemantic({ userMessage: msg, ...(embedTexts ? { embedTexts } : {}) });
}

/** `[RESEARCH MODE]` view: an `ask` the web answers. */
export function resolveResearchOnly(webIntent: SubmitWebIntent, actClass: UserActClass): boolean {
  return actClass === "ask" && webIntent === "research";
}

/**
 * The submit's deliverable is the text answer: the research view, or a chat
 * submit with no deliverable family — nothing else is produced there, so
 * reading and searching is the work. Structure, not a classifier hit: an
 * overlay miss on a research question does not turn it into a prelude.
 */
export function answerIsDeliverable(
  harness: Pick<TaskHarnessContext, "researchOnly" | "deliverableFamily">,
  responseMode: "chat" | "code"
): boolean {
  return (
    harness.researchOnly || (responseMode === "chat" && harness.deliverableFamily === undefined)
  );
}

/**
 * Initial run goal as a view of the act class: commitment classes
 * (`until_done`, `greenfield_build`) terminate in a change, an `ask`
 * (question, explanation, research — the overlay's view) in an answer;
 * otherwise the investigate overlay ("list the bugs, change nothing")
 * decides ({@link resolveOpenRunGoal}). The model corrects a wrong start with
 * `request_run_goal`.
 */
export function actClassRunGoal(actClass: UserActClass): RunGoal | undefined {
  if (actClass === "until_done" || actClass === "greenfield_build") return "change";
  if (actClass === "ask") return "investigate";
  return undefined;
}

/**
 * The submit's run goal with its provenance. The overlay only ever answers
 * `investigate` on a hit; its `change` is the absence of a hit, so it counts
 * as `default`, not as evidence.
 */
export function foldRunGoal(
  actClass: UserActClass,
  openGoal: RunGoal
): { runGoal: RunGoal; runGoalSource: RunGoalSource } {
  const fromActClass = actClassRunGoal(actClass);
  if (fromActClass) return { runGoal: fromActClass, runGoalSource: "act_class" };
  if (openGoal === "investigate") return { runGoal: openGoal, runGoalSource: "overlay" };
  return { runGoal: openGoal, runGoalSource: "default" };
}

/**
 * The investigate overlay's answer, independent of the act class, so a caller
 * whose act class is still pending can start it beside the other views and
 * fold the two through {@link actClassRunGoal}.
 */
export async function resolveOpenRunGoal(
  msg: string,
  embedTexts?: ContrastiveEmbedFn
): Promise<RunGoal> {
  if (!embedTexts) return "change";
  return refineInvestigateGoal({ lexical: "change", userMessage: msg, embedTexts });
}
