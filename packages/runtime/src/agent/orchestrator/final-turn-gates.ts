/**
 * Final-turn gate pipeline — the ordered checks a TEXT-ONLY model turn must
 * pass before it is accepted as the final answer.
 *
 * A declarative, individually testable gate list:
 *  - each gate is PURE — it reads the precomputed context and returns an
 *    action (or null to pass); every side effect (history discard, run
 *    controls, tool refresh, recovery budgets) is executed by the
 *    orchestrator's interpreter, keeping one place where mutations happen;
 *  - the array order IS the decision order (golden-tested);
 *  - no gate is built on phrase heuristics; every gate reads structure:
 *    the submit snapshot (run goal, research / deliverable views), writes,
 *    tool results and the folder match of this request, trailing punctuation,
 *    length, consecutive-turn counts, XML remnants.
 *
 * Behavior contract: gates stay pure; the interpreter in `finalize-turn.ts`
 * owns side effects. The answer-commit plane (`answer-commit-policy.ts`) owns
 * when a text-only answer becomes user-visible and when withdraw banners fire.
 *
 * Signal computation lives in `final-turn-gate-context.ts`.
 */

import type { PreferredEditFormat } from "../edit-guidance.js";
import { extractClaimNumbers, unverifiedClaims } from "../evidence/numeric-claims.js";
import type { StrictnessClass } from "../harness-strictness.js";
import type { InterventionEvidence } from "../policy/types.js";
import {
  buildRecoveryModeMessageResolved,
  buildTextOnlyPlanRecoveryMode,
  buildPendingBackgroundWorkRecoveryMode
} from "./recovery-mode.js";
import {
  buildFinalTurnGateContext,
  type FinalTurnGateContext,
  type FinalTurnGateInput,
  type FinalTurnSignals
} from "./final-turn-gate-context.js";

export {
  buildFinalTurnGateContext,
  type FinalTurnGateContext,
  type FinalTurnGateInput,
  type FinalTurnSignals
};

/** Tool names the model may reach for first, by edit format — offered ones only. */
function firstToolSuggestions(
  format: PreferredEditFormat,
  offeredToolNames: ReadonlySet<string>
): string[] {
  const candidates =
    format === "whole"
      ? ["workspace_create", "workspace_append", "shell_exec"]
      : ["workspace_replace", "workspace_replace_symbol", "workspace_read", "shell_exec"];
  return candidates.filter((name) => offeredToolNames.has(name));
}

const LONG_ANALYSIS_THRESHOLD = 6_000;

export type FinalTurnGateAction =
  /** Accept the text as the final answer and end the run (early break). */
  | { kind: "deliver" }
  /**
   * Discard the turn (a streamed answer stays visible — `finalize-turn.ts`
   * `keepVisibleAnswerAndContinue`), set a one-shot run-control, retry.
   * `code` is required for the answer-commit notice plane.
   */
  | {
      kind: "discard_retry";
      code: string;
      controlKey: string;
      controlMessage: string;
    }
  /**
   * Text-only tool-plan recovery: the interpreter runs the budgeted
   * recoverTextOnlyAssistantTurn(message, code); when the budget is exhausted
   * the turn is delivered instead.
   */
  | { kind: "recover_plan"; code: string; message: string };

export interface FinalTurnGate {
  id: string;
  /** Serving classes it applies to; the pipeline skips a gate its class resolves `off` for. */
  strictnessClass: StrictnessClass;
  evidence: InterventionEvidence;
  /** Per-submit discard budget; default FINAL_TURN_GATE_RETRY_LIMIT. */
  maxRetries?: number;
  evaluate(ctx: FinalTurnGateContext): FinalTurnGateAction | null;
}

/** First listed file the text names by relative path or base name as an exact token. */
function namedListedFile(text: string, files: readonly string[]): string | null {
  for (const file of files) {
    for (const name of [file, file.slice(file.lastIndexOf("/") + 1)]) {
      if (!name) continue;
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (
        new RegExp(`(?<![A-Za-z0-9_./\\\\-])${escaped}(?![A-Za-z0-9_/-]|\\.[A-Za-z0-9])`).test(text)
      )
        return file;
    }
  }
  return null;
}

export const FINAL_TURN_GATES: FinalTurnGate[] = [
  {
    // Work THIS submit auto-backgrounded, still in flight and not yet looked
    // at — do not deliver a final answer (or claim verify) blind. The list is
    // owner-scoped by the interpreter (finalize-turn.ts): `shell_start`
    // servers, earlier submits, sub-agents and the user's terminal never hold
    // an answer, and a wait/read on the task releases it. The discarded draft
    // is rolled back from the output counters.
    id: "background-shell-pending",
    strictnessClass: "universal",
    evidence: {
      kind: "incident",
      note: "An answer given while this run's own background task is still in flight is blind."
    },
    evaluate(ctx) {
      const pending = ctx.pendingBackgroundShellTasks ?? [];
      if (pending.length === 0) return null;
      const mode = buildPendingBackgroundWorkRecoveryMode(pending);
      return {
        kind: "discard_retry",
        code: "background_shell_pending",
        controlKey: "background-shell-pending",
        controlMessage: buildRecoveryModeMessageResolved(mode, ctx.servingClass)
      };
    }
  },
  {
    // Tool-call markup left in the answer text: a block the in-band scanner
    // consumed is already cut from the content (`extractInbandToolCalls`), so
    // only a block that did not parse reaches this gate. Re-ask for a whole call.
    id: "xml-remnant",
    strictnessClass: "universal",
    evidence: {
      kind: "incident",
      note: "A tool call written as text that did not parse leaves markup in the answer; a re-ask for a whole call fixes it."
    },
    evaluate(ctx) {
      if (
        ctx.responseMode === "code" &&
        ctx.consecutiveText < 3 &&
        ctx.signals.hasXmlToolCallRemnant
      ) {
        return {
          kind: "discard_retry",
          code: "xml_tool_remnant",
          controlKey: "xml-tool-recovery",
          controlMessage: buildRecoveryModeMessageResolved(
            buildTextOnlyPlanRecoveryMode(
              "Your previous response contained a tool call written as text that could not be run, and was removed from working context.",
              {
                exitCondition: "the intended tool is called as one complete, well-formed call",
                forbiddenPatterns: ["partial or unterminated tool-call markup in assistant text"]
              }
            ),
            ctx.servingClass
          )
        };
      }
      return null;
    }
  },
  {
    // Figures from local documents must be figures the tools returned this
    // submit, or one step from them (`numeric-derivation.ts`). One steer, then
    // the answer is delivered as it is — fail open, never a block.
    // Language-neutral. The revision is written to the user: below the answer
    // they already see, or as the whole answer when it was taken back.
    id: "numeric-claims",
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "unmeasured",
      note: "Figures absent from tool results are guessed to be invented; the gate did not fire in the ablation run."
    },
    maxRetries: 1,
    evaluate(ctx) {
      const evidence = ctx.documentEvidence;
      if (ctx.responseMode !== "chat" || !evidence?.documentToolsRan) return null;
      if (extractClaimNumbers(ctx.trimmed).length < 2) return null;
      const unverified = unverifiedClaims(ctx.trimmed, evidence.values, evidence.passages);
      if (unverified.length === 0) return null;
      const shown = unverified.slice(0, 6).join(", ");
      const shownToUser = ctx.answerShownToUser === true;
      return {
        kind: "discard_retry",
        code: "unverified_numbers",
        controlKey: "unverified-numbers",
        controlMessage: buildRecoveryModeMessageResolved(
          buildTextOnlyPlanRecoveryMode(
            `Your answer stated figures that no tool result of this request contains: ${shown}.`,
            {
              exitCondition: shownToUser
                ? 'a short note gives each of these figures with its source or its inputs (e.g. "2.550 € = 3.000 € × 0,85"), or corrects it'
                : 'every figure is copied from a tool result, shown with its inputs (e.g. "2.550 € = 3.000 € × 0,85"), or computed with a tool',
              ...(ctx.offeredToolNames.has("run_analysis")
                ? { suggestedTools: ["run_analysis"] }
                : {}),
              forbiddenPatterns: ["figures from memory or rounding presented as read values"],
              answerRevision: { shownToUser }
            }
          ),
          ctx.servingClass
        )
      };
    }
  },
  {
    // An answer that names a file the folder index listed for this request
    // must rest on a read of it: no tool ran, so the file's content is a
    // guess. Structure, not claim words: the answer carries a listed path or
    // base name as an exact token (any language). One steer, then fail open.
    id: "unsearched-file-claim",
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "unmeasured",
      note: "Naming an unread listed file is guessed to be a guess; no eval measured it."
    },
    maxRetries: 1,
    evaluate(ctx) {
      const evidence = ctx.documentEvidence;
      if (!evidence?.filesOnlyViaTools || (evidence.toolResults ?? 0) > 0) return null;
      if (ctx.signals.endsWithQuestion) return null;
      const named = namedListedFile(ctx.trimmed, evidence.folderFiles ?? []);
      if (!named) return null;
      // A file the user named themselves is their reference, not a claim about its content.
      if (namedListedFile(evidence.requestText ?? "", [named])) return null;
      const searchTools = [
        "workspace_search",
        "workspace_navigate",
        "search_project_knowledge",
        "workspace_read"
      ].filter((name) => ctx.offeredToolNames.has(name));
      return {
        kind: "discard_retry",
        code: "unsearched_file_claim",
        controlKey: "unsearched-file-claim",
        controlMessage: buildRecoveryModeMessageResolved(
          buildTextOnlyPlanRecoveryMode(
            `Your answer names \`${named}\`, which no tool read in this request.`,
            {
              exitCondition:
                "the answer rests on a read of the files it names, done in this request",
              ...(searchTools.length ? { suggestedTools: searchTools } : {}),
              forbiddenPatterns: ["reporting a file's content without reading it"]
            }
          ),
          ctx.servingClass
        )
      };
    }
  },
  {
    // One fragile-only gate for all text-only/no-action shapes. The internal
    // trigger shape (short narrated plan, long analysis, repeated text) is
    // intentionally not exposed as three competing recovery voices.
    id: "text-only-no-action",
    strictnessClass: "fragile_baseline",
    evidence: {
      kind: "unmeasured",
      note: "Narrated plans without a call; the gate did not fire in the ablation run."
    },
    evaluate(ctx) {
      // Structure, not words: a text turn announces work when it ends with an
      // introducer, when an implementation submit has written nothing yet
      // (code), or when the submit's research / deliverable view routes to a
      // tool that has not run (chat). Phrase reading would recover finished
      // answers ("Running node main.js now prints OK" after the fix landed).
      const length = ctx.signals.answerLength;
      const narratedPlan =
        ctx.consecutiveText === 1 &&
        length > 10 &&
        length < 3000 &&
        ((ctx.signals.endsWithIntroducer && length < 500) ||
          ctx.signals.unexecutedImplementation ||
          ctx.signals.hasDeliverableToolIntent ||
          ctx.signals.hasWebResearchToolIntent);
      const longAnalysis = ctx.consecutiveText === 1 && length > LONG_ANALYSIS_THRESHOLD;
      const repeatedText = ctx.consecutiveText >= 2 && length > 200;
      if (!narratedPlan && !longAnalysis && !repeatedText) return null;

      if (!ctx.signals.shouldRecoverTextOnlyToolPlan) return { kind: "deliver" };
      return {
        kind: "recover_plan",
        code: "text_only_no_action",
        message:
          ctx.signals.hasDeliverableToolIntent || ctx.signals.hasWebResearchToolIntent
            ? ctx.signals.toolRecoveryMessage
            : buildRecoveryModeMessageResolved(
                buildTextOnlyPlanRecoveryMode(
                  "Your previous response narrated work but took no action.",
                  {
                    exitCondition: longAnalysis
                      ? "the next response starts with a tool call and no introductory text"
                      : "the next turn is a tool call or the final answer",
                    ...(longAnalysis
                      ? {
                          suggestedTools: firstToolSuggestions(
                            ctx.preferredEditFormat,
                            ctx.offeredToolNames
                          )
                        }
                      : {})
                  }
                ),
                ctx.servingClass
              )
      };
    }
  }
];

/** Golden-test surface: the decision order of the pipeline. */
export const FINAL_TURN_GATE_ORDER = FINAL_TURN_GATES.map((gate) => gate.id);
