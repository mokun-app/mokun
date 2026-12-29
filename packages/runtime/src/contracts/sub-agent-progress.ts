import type { DisplayPhrase } from "./presentation-types.js";
import type { ProviderUsageReport } from "./provider-usage.js";
import type { StepDetail } from "./step-detail-types.js";
import type { StoreMessage } from "./store-message.js";

/** What a finished call shows a person in the agent's own chat; the model reads its own rendering. */
export interface SubAgentToolResult {
  output: string;
  uiDiff?: string;
  displaySummary?: string;
  displayPhrase?: DisplayPhrase;
  displayActions?: string[];
  sources?: Array<{ url: string; title?: string; snippet?: string; favicon?: string }>;
  detail?: StepDetail;
}

/**
 * Structured progress of a sub-agent run. Lifecycle (start / finish) is the
 * handler's `child_added` / `child_finished`; these fill the run in between.
 */
export type SubAgentProgress =
  /** A model call begins. */
  | { kind: "turn_started" }
  /** The main agent's message entered the running conversation. */
  | { kind: "parent_message"; text: string }
  /** What the running model call has thought and said so far. */
  | { kind: "text_streaming"; reasoning: string; content: string }
  /**
   * A tool call's arguments are still streaming (`argumentsJson` is the partial
   * text so far). `cwd` is the directory the call's paths resolve against when
   * it is not the parent's (a worktree).
   */
  | {
      kind: "tool_streaming";
      toolCallId: string;
      toolName: string;
      argumentsJson: string;
      cwd?: string;
    }
  /** A tool call starts executing. */
  | { kind: "tool_started"; toolCallId: string; toolName: string; argumentsJson: string }
  /** A tool call returned (`failed`: an error result or a refused call). */
  | {
      kind: "tool_finished";
      toolCallId: string;
      toolName: string;
      argumentsJson: string;
      failed: boolean;
      /** A dry run answered the call without running it. */
      previewed?: true;
      /** Absent where only the call is known: a run rebuilt from old notices. */
      result?: SubAgentToolResult;
    }
  /** What a running tool reports it does right now (`display-catalog/tool-progress.ts`). */
  | {
      kind: "tool_activity";
      toolCallId: string;
      activity: string;
      activityPhrase?: DisplayPhrase;
    }
  /** One model turn ended: host-reported usage and how the turn ended. */
  | {
      kind: "turn";
      turn: number;
      /** The calls the model made this turn (empty: it answered). */
      toolCalls: NonNullable<StoreMessage["toolCalls"]>;
      content: string;
      reasoning: string;
      usage?: ProviderUsageReport;
    };
