import type { DisplayPhrase } from "./presentation-types.js";
import type { ProviderUsageReport } from "./provider-usage.js";

/**
 * Structured progress of a sub-agent run. Lifecycle (start / finish) is the
 * handler's `child_added` / `child_finished`; these fill the run in between.
 */
export type SubAgentProgress =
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
    }
  /** The agent's own prose between tool calls (activity line only). */
  | { kind: "note"; text: string }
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
      /** Tools the model called this turn (empty: it answered). */
      toolNames: string[];
      usage?: ProviderUsageReport;
    };
