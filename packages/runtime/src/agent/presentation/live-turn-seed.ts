import type {
  FileChangeStat,
  StepPhrases,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";

/** One transcript item a fresh tracker rebuilds the open user turn from, in transcript order. */
export type LiveTurnSeedEntry =
  /** A rail already persisted on an assistant message — cumulative from the turn start. */
  | { kind: "segment"; steps: readonly TurnStepSnapshot[] }
  /** Assistant prose of the turn (mid-turn narration, or an answer the run continued past). */
  | { kind: "answer"; text: string; messageId: string }
  | {
      kind: "tool";
      toolCallId: string;
      toolName: string;
      isError?: boolean;
      presentation?: {
        outline?: true;
        title?: string;
        summary?: string;
        subtitle?: string;
        phrases?: StepPhrases;
        icon?: TurnStepSnapshot["icon"];
        targetPath?: string;
        targetPaths?: string[];
        command?: string;
        program?: string;
        outcome?: string;
        tone?: TurnStepSnapshot["tone"];
        additions?: number;
        deletions?: number;
        fileChanges?: FileChangeStat[];
      };
      startedAt?: number;
      completedAt?: number;
    };
