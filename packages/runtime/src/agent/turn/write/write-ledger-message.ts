import { type ModelRuntimeProfile } from "../../../models/model-runtime-profile.js";
import { targetedRepairHint } from "../../../tools/workspace-write/edit-guidance.js";

export interface LedgerWrite {
  path: string;
  tool: string;
}

export type WriteLedgerScope = "chat" | "code" | "sub_agent";

/** The one text of a "saved changes so far" ledger, for chat, code and sub-agent runs. */
export function renderWriteLedger(
  writes: readonly LedgerWrite[],
  scope: WriteLedgerScope,
  preferredEditFormat: ModelRuntimeProfile["preferredEditFormat"] = "replace"
): string {
  const changedList = writes
    .slice(-8)
    .map((entry) => `\`${entry.path}\` via ${entry.tool}`)
    .join(", ");
  if (scope === "chat") {
    return (
      `[CHAT ARTIFACT WRITE LEDGER] Saved artifact changes this session: ${changedList}. ` +
      "If more sections remain, append them; otherwise answer the user directly with the saved path or result."
    );
  }
  if (scope === "sub_agent") {
    return (
      `[WORKSPACE WRITE LEDGER] Saved changes in this sub-agent: ${changedList}. ` +
      "Treat later reads of these paths as verification of saved work, not a reason to restart the same slice. " +
      "Append only fresh missing sections, or use a clean workspace_create rewrite / targeted replace/edit if append chunks corrupted the file."
    );
  }
  return (
    `[WORKSPACE WRITE LEDGER] Saved changes this session: ${changedList}. ` +
    "Treat later reads of these paths as verification of saved work, not a reason to restart the same build. " +
    "If a read shows unexpected old content, diagnose path/overwrite/tool-result mismatch first. " +
    `If an append-built file is structurally corrupted or has duplicate sections, repair with ${targetedRepairHint(preferredEditFormat)}. ` +
    "Next action should be append remaining planned sections, update todos, or run verification."
  );
}

export function buildWriteLedgerMessage(options: {
  writes: LedgerWrite[];
  isCodeMode: boolean;
  preferredEditFormat: ModelRuntimeProfile["preferredEditFormat"];
}): string {
  return renderWriteLedger(
    options.writes,
    options.isCodeMode ? "code" : "chat",
    options.preferredEditFormat
  );
}
