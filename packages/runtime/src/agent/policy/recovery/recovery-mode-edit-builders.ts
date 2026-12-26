/** RecoveryMode builders whose exit repairs a failed or guarded file edit. */

import type { PreferredEditFormat } from "../../../tools/workspace-write/edit-guidance.js";
import {
  editToolsForPath,
  existingFileRewriteLane,
  pathKindHasSymbols
} from "../../../tools/workspace-write/edit-guidance.js";
import type { RecoveryModeState } from "./recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./recovery-evidence-scope.js";

export function buildPrecisionEditRecoveryMode(
  path: string | undefined,
  format: PreferredEditFormat
): RecoveryModeState {
  const { allowSymbolEdit, suggestedTools } = editToolsForPath(path, format);
  const whole = format === "whole";
  return {
    kind: "precision_edit",
    summary: "A precision edit failed and needs a different recovery path.",
    requiredNextAction: whole
      ? "rewrite_existing_file"
      : allowSymbolEdit
        ? "use_symbol_edit"
        : "repair_current_file",
    exitCondition: whole
      ? "the file is rewritten from bytes in context via workspace_create (overwrite is allowed)"
      : allowSymbolEdit
        ? "the next edit uses a larger unique needle, symbol-level edit, or clean whole-file repair"
        : "the next edit uses a larger unique needle, replace_all for identical copies, or a full-file workspace_replace (old_string = the current content)",
    ...(path ? { subjectPaths: [path] } : {}),
    forbiddenPatterns: ["retrying the identical failing old_string"],
    allowedToolFamilies: ["repair edit"],
    suggestedTools: whole
      ? ["workspace_create", "workspace_append", "workspace_read"]
      : suggestedTools,
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.failedPrecisionEdit
  };
}

/**
 * Consecutive match_miss replace thrash. A steer, never a block: the exit is the
 * diagnostic bytes, a needle copied from a fresh read, a symbol edit, or a
 * full-file replace on the existing path (never create-on-existing).
 */
export function buildMatchMissStreakRecoveryMode(
  path: string | undefined,
  options?: { hasSuggestedOldString?: boolean }
): RecoveryModeState {
  const hasSuggested = options?.hasSuggestedOldString === true;
  const allowSymbol = pathKindHasSymbols(path);
  return {
    kind: "precision_edit",
    summary: path
      ? `\`workspace_replace\` keeps missing on \`${path}\`; the needle does not match the file's bytes.`
      : "`workspace_replace` keeps missing; the needle does not match the file's bytes.",
    requiredNextAction: hasSuggested
      ? "repair_current_file"
      : allowSymbol
        ? "use_symbol_edit"
        : "rewrite_existing_file",
    exitCondition: hasSuggested
      ? "the next replace pastes suggested_old_string / preview bytes verbatim, or a needle copied from a fresh read"
      : allowSymbol
        ? "the next edit uses workspace_replace_symbol or a replace whose old_string is copied from a fresh read"
        : `the file is fixed in place — ${existingFileRewriteLane("replace")}`,
    ...(path ? { subjectPaths: [path] } : {}),
    forbiddenPatterns: ["retrying workspace_replace with an invented or near-duplicate old_string"],
    allowedToolFamilies: ["repair edit"],
    suggestedTools: hasSuggested
      ? allowSymbol
        ? ["workspace_replace", "workspace_replace_symbol", "workspace_read"]
        : ["workspace_replace", "workspace_read"]
      : allowSymbol
        ? ["workspace_replace_symbol", "workspace_read", "workspace_replace"]
        : ["workspace_read", "workspace_replace"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.matchMissStreak
  };
}

export function buildWriteRecoveryMode(
  path: string | undefined,
  format: PreferredEditFormat = "replace"
): RecoveryModeState {
  return {
    kind: "write_recovery",
    summary:
      "A guarded write is recovered by reading the current file, then re-applying the edit or deciding it is not needed.",
    requiredNextAction: "complete_write_recovery",
    exitCondition:
      "the current file was read, then the edit re-applied or judged unnecessary — a targeted read of the exact region is fine; do not full re-read bytes already in context",
    ...(path ? { subjectPaths: [path] } : {}),
    forbiddenPatterns: [
      "browser QA before write recovery",
      "full re-read of a path whose bytes are already in context"
    ],
    allowedToolFamilies: ["workspace read", "repair edit"],
    // The edit lane the model's profile teaches: a whole-file model is told
    // never to use exact replace, so its recovery must not suggest it.
    suggestedTools:
      format === "whole"
        ? ["workspace_read", "workspace_create", "workspace_append"]
        : [
            "workspace_read",
            "workspace_replace",
            "workspace_replace_symbol",
            "workspace_edit_anchored"
          ],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.guardedWriteRecovery
  };
}
