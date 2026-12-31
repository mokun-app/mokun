import { truncate } from "../../../utils/text-utils.js";
import { type RunControlHost } from "../run-controls.js";
import { stopWithAnswer } from "./complete-turn.js";
import type { CompletionGateHost } from "./finalize-turn-qa-gate.js";
import { attributeFailure, type CheckRerun } from "../../turn/run/done-check-baseline.js";
import type { OrchestratorHost, TurnContext } from "./types.js";
import type { FinalizePhaseHost } from "./phase-hosts.js";
import type { RecoveryBudget } from "../../turn/run/recovery-budgets.js";

export const MAX_FAILURE_OUTPUT_CHARS = 2_400;

/**
 * Failure lines a delivered note quotes: enough to name the red check, short
 * enough to stay one list item.
 * @provenance design
 */
const NOTE_FAILURE_LINES = 3;

/**
 * Characters of those lines in the note.
 * @provenance cap
 */
const NOTE_FAILURE_CHARS = 240;

export type DoneCheckHost = RunControlHost &
  CompletionGateHost &
  Parameters<typeof stopWithAnswer>[0] &
  Pick<OrchestratorHost, "preRunTree" | "recordRecovery" | "responseMode" | "workspaceRoot"> &
  Pick<FinalizePhaseHost, "finalQaGateMode">;

export interface DoneCheckGateOptions {
  host: DoneCheckHost;
  tctx: TurnContext;
  discardCurrentAssistantTurn: (auditCode?: string) => boolean;
  assistantText: string;
}

export interface DoneCheckFailure {
  checkId: string;
  causeCode: string;
  cause: string;
  remedy: string;
  headline: string;
  stopHeading: string;
  evidence: string;
  budget: RecoveryBudget;
  /** What a delivered note calls the check, and the first failure lines it quotes. */
  noteLabel: string;
  noteDetail: string;
  /** The run read this failure and left the tree as it was. */
  shownBefore?: boolean;
}

/** The first failure lines as one list-item line. */
export function noteDetailOf(own: readonly string[]): string {
  const lines = own.flatMap((entry) => entry.split("\n")).filter((line) => line.trim() !== "");
  return truncate(lines.slice(0, NOTE_FAILURE_LINES).join(" | "), NOTE_FAILURE_CHARS);
}

/**
 * The failure lines this run caused. Pre-existing ones are reported to the
 * user once (execution signal) and never block.
 */
export async function ownFailures(
  options: DoneCheckGateOptions,
  changed: string[],
  checkId: string,
  postText: string,
  rerun: CheckRerun
): Promise<string[]> {
  const { host } = options;
  host.transitionTurn("verifying", `${checkId}_baseline`);
  let attribution;
  try {
    attribution = await attributeFailure({
      workspaceRoot: host.workspaceRoot,
      source: host.preRunTree,
      changedFiles: changed,
      postText,
      rerun
    });
  } catch (error) {
    console.warn(`[done-checks] could not attribute ${checkId} failures:`, error);
    return [postText.trim() || `${checkId} failed`];
  }
  return attribution.own;
}

export function formatOwnFailures(own: readonly string[]): string {
  const shown = own.slice(0, 40).join("\n");
  return `Failures introduced by this run (${own.length}; pre-existing ones are not listed):\n${shown}`.slice(
    0,
    MAX_FAILURE_OUTPUT_CHARS
  );
}
