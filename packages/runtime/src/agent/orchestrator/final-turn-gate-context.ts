/**
 * Final-turn gate signals — pure context builder for the gate pipeline.
 *
 * Computes recovery routing flags from a single turn snapshot — from
 * structure (the submit snapshot's act class and views, whether a write or the
 * routed tool ran this request, trailing punctuation), never from the words of
 * the model's answer, so the same answer gets the same decision in every
 * language. Side effects stay in the
 * orchestrator interpreter (`finalize-turn.ts`).
 */

import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { stripQuotedText } from "../assistant-self-intent.js";
import { isSubstantialAssistantAnswer } from "./empty-turn-policy.js";
import { hasForeignToolCallMarkup } from "../dialect/foreign-markup.js";
import type { SubmitWebIntent } from "../task-harness/task-harness-types.js";
import type { DeliverableFamily } from "../task-harness/task-harness-deliverable-view.js";
import type { PreferredEditFormat } from "../../tools/workspace-write/edit-guidance.js";
import {
  buildRecoveryModeMessageResolved,
  buildTextOnlyPlanRecoveryMode
} from "../policy/recovery/recovery-mode.js";
import {
  classifyChatTurnUserIntent,
  type ChatTurnUserIntent
} from "../turn/run/answer-commit-policy.js";

/**
 * Leaked tool-call markup in the model's OWN words. Fenced code, blockquotes,
 * quoted strings and inline code are stripped first (assistant-self-intent
 * plane): a code-mode answer that documents a `<tool_call>` sample is an
 * answer, not a malformed call — discarding it lost the deliverable.
 */
export function hasAssistantXmlToolCallRemnant(text: string): boolean {
  const own = stripQuotedText(text).replace(/`[^`\n]*`/g, " ");
  return hasForeignToolCallMarkup(own);
}

export interface FinalTurnGateInput {
  responseMode: "chat" | "code";
  /** Trimmed visible content of the turn. */
  trimmed: string;
  reasoningContent: string;
  consecutiveText: number;
  /** Submit snapshot (`TaskHarnessContext.webIntent`) — never re-classified here. */
  webIntent: SubmitWebIntent;
  hasWebSearchTool: boolean;
  hasWebCollectTool: boolean;
  webResearchRanInHistory: boolean;
  preferredEditFormat: PreferredEditFormat;
  /**
   * Tool names on this request. Recovery copy may only SUGGEST offered tools —
   * naming an absent one steers the model into an unknown-tool call.
   */
  offeredToolNames: ReadonlySet<string>;
  /**
   * The run's current goal (`LoopTurnContext.runGoal`: the snapshot's view,
   * corrected by `request_run_goal`) — `change` means the request edits files.
   * Set only when something decided it (act class, investigate overlay, the
   * model's override): the undecided default `change` is not evidence, so an
   * absent value means unknown.
   */
  runGoal?: import("../task-harness/task-harness-types.js").RunGoal;
  /** Snapshot act class when known — do not re-parse the user message. */
  actClass?: import("../task-harness/task-harness-types.js").UserActClass;
  /** Submit serving class — recovery-message verbosity, not a schema gate. */
  servingClass?: import("../task-harness/task-harness-types.js").ServingClass;
  /** True when this session already wrote workspace files. */
  workspaceWritesLanded?: boolean;
  /**
   * A tool returned a result since the latest user message: the model has
   * gathered evidence, so its text is a report on it, not an unexecuted plan.
   */
  toolsRanThisRequest?: boolean;
  /** Chat: the snapshot's deliverable-family view (`TaskHarnessContext.deliverableFamily`). */
  deliverableFamily?: DeliverableFamily;
  /** Chat: the family's renderer or any call not declared read-only returned a result since the latest user message. */
  actedThisRequest?: boolean;
  /**
   * Running tasks the harness auto-backgrounded (`shell_exec` outlived its
   * foreground wait) — the model is implicitly waiting on them, so they hold a
   * final answer. Deliberate `shell_start` tasks (dev servers) are not listed.
   */
  pendingBackgroundShellTasks?: ReadonlyArray<
    import("../policy/recovery/recovery-mode-background-wait.js").BackgroundTaskRef
  >;
  /**
   * Local-document evidence of this submit (chat): whether document tools ran
   * and every number their results contained — backs figures in the answer.
   */
  documentEvidence?: import("./submit-document-evidence.js").SubmitDocumentEvidence;
  /**
   * This turn's text streamed to the user and a gate that is not about invalid
   * output keeps it visible (answer-commit plane): a revision appears below it.
   */
  answerShownToUser?: boolean;
}

/** A turn that ends introducing what follows (`:`, `：`, `…`) — punctuation, any language. */
const ENDS_WITH_INTRODUCER = /(?:[:：…]|\.\.\.)\s*$/u;
/** A turn that ends asking the user — a legitimate yield, never an unexecuted plan. */
const ENDS_WITH_QUESTION = /[?？؟]\s*$/u;

export interface FinalTurnSignals {
  combined: string;
  /**
   * Length of the visible answer in Latin-character equivalents — the one
   * length every gate threshold reads, so a Japanese answer weighs what its
   * English twin does.
   */
  answerLength: number;
  /** Code: a change run (`runGoal`) with no write yet this session. */
  unexecutedImplementation: boolean;
  /** The turn ends with an introducer — it announces, not delivers. */
  endsWithIntroducer: boolean;
  /** The turn ends asking the user (`?` `？` `؟`) — a legitimate yield. */
  endsWithQuestion: boolean;
  /** Chat: the research view is on and no web tool ran this request. */
  hasWebResearchToolIntent: boolean;
  /** Chat: the deliverable view names a family and its renderer has not run this request. */
  hasDeliverableToolIntent: boolean;
  shouldRecoverTextOnlyToolPlan: boolean;
  toolRecoveryMessage: string;
  hasXmlToolCallRemnant: boolean;
  /** User ask/act/verify — answer-commit plane. */
  userIntent: ChatTurnUserIntent;
  /** Substantial answer to an ask-intent user turn — prefer deliver. */
  substantialAskAnswer: boolean;
}

export interface FinalTurnGateContext extends FinalTurnGateInput {
  signals: FinalTurnSignals;
}

/** The recovery copy for a text-only turn, worded for the route it missed. */
function buildTextOnlyToolRecoveryMessage(
  hasDeliverableToolIntent: boolean,
  hasWebResearchToolIntent: boolean,
  servingClass: FinalTurnGateInput["servingClass"]
): string {
  return hasDeliverableToolIntent
    ? buildRecoveryModeMessageResolved(
        buildTextOnlyPlanRecoveryMode(
          "Your previous response answered a request for a deliverable but called no tool.",
          {
            exitCondition: "the tool that creates the deliverable has been called",
            allowedToolFamilies: ["deliverable creation"]
          }
        ),
        servingClass
      )
    : hasWebResearchToolIntent
      ? buildRecoveryModeMessageResolved(
          buildTextOnlyPlanRecoveryMode(
            "Your previous response answered a web-research request, but no web tool was called.",
            {
              exitCondition: "a web tool has run and the answer cites its sources",
              allowedToolFamilies: ["web research"],
              // Exact tools are justified here: the failure *was* not calling
              // one of them.
              suggestedTools: ["web_search", "web_fetch"]
            }
          ),
          servingClass
        )
      : buildRecoveryModeMessageResolved(
          buildTextOnlyPlanRecoveryMode(
            "Your previous assistant text was only a non-executed plan and has been removed from working context."
          ),
          servingClass
        );
}

export function buildFinalTurnGateContext(input: FinalTurnGateInput): FinalTurnGateContext {
  const { trimmed, reasoningContent } = input;
  const combined = [trimmed, reasoningContent].join(" ");

  const userIntent = classifyChatTurnUserIntent(input.actClass);
  const substantialAskAnswer = userIntent === "ask" && isSubstantialAssistantAnswer(trimmed);
  const answerLength = latinEquivalentLength(trimmed);
  const endsWithIntroducer = ENDS_WITH_INTRODUCER.test(trimmed);
  const endsWithQuestion = ENDS_WITH_QUESTION.test(trimmed);
  // Code: the run's goal is a change and nothing was written yet — a text-only
  // turn here announces work instead of doing it, whatever words it uses. Once
  // a write landed, a text turn is a report and is delivered; an investigate
  // run (review, audit, "find and list") answers in text by design.
  // A text turn after this request's tool results reports on that evidence
  // (a web lookup answered after search + fetch is not an "unexecuted
  // change"); work announced after exploring is still caught by the introducer
  // ending.
  const evidenceGathered = input.toolsRanThisRequest === true;
  const unexecutedImplementation =
    input.responseMode === "code" &&
    input.runGoal === "change" &&
    input.workspaceWritesLanded !== true &&
    !evidenceGathered &&
    !endsWithQuestion;
  // Chat routes come from the submit's views, never from the answer's words.
  const hasWebResearchToolIntent =
    input.responseMode === "chat" &&
    input.hasWebSearchTool &&
    input.webIntent === "research" &&
    !input.webResearchRanInHistory &&
    !evidenceGathered;
  const hasDeliverableToolIntent =
    input.responseMode === "chat" &&
    input.deliverableFamily !== undefined &&
    input.actedThisRequest !== true;
  const toolRecoveryMessage = buildTextOnlyToolRecoveryMessage(
    hasDeliverableToolIntent,
    hasWebResearchToolIntent,
    input.servingClass
  );

  // A question to the user is a yield for every route: building on guessed
  // inputs is worse than waiting for the answer.
  const shouldRecoverTextOnlyToolPlan =
    !substantialAskAnswer &&
    !endsWithQuestion &&
    (unexecutedImplementation ||
      (input.responseMode === "code" && endsWithIntroducer) ||
      hasDeliverableToolIntent ||
      hasWebResearchToolIntent);

  const hasXmlToolCallRemnant = hasAssistantXmlToolCallRemnant(trimmed);

  return {
    ...input,
    signals: {
      combined,
      answerLength,
      unexecutedImplementation,
      endsWithIntroducer,
      endsWithQuestion,
      hasWebResearchToolIntent,
      hasDeliverableToolIntent,
      shouldRecoverTextOnlyToolPlan,
      toolRecoveryMessage,
      hasXmlToolCallRemnant,
      userIntent,
      substantialAskAnswer
    }
  };
}
