/** Typed outcome of one post-write repair evaluation, and its single text renderer. */

export type RepairRollback =
  | {
      state: "restored";
      baselineErrors: number;
      rejectedErrors: number;
      /** The same error was already rolled back once for this file. */
      repeat: boolean;
      /** Diagnostics of the rejected edit, temp paths already mapped to the project path. */
      rejectedReport: string | null;
      rejectedRegion: string | null;
    }
  | { state: "failed"; message: string }
  | { state: "off"; baselineErrors: number; errors: number };

export interface RepairReport {
  path: string;
  rollback?: RepairRollback;
  /** Error lines to fix; absent when the edit left no new errors. */
  errors?: string;
  /** Present when the error count rose and the edit is kept. */
  delta?: { baseline: number; errors: number };
  stall?: { attempts: number; best?: { errorCount: number } };
  /** `workspace_revert` is on this request's surface. */
  revertOffered: boolean;
}

function renderRollback(path: string, rollback: RepairRollback, revertOffered: boolean): string {
  if (rollback.state === "failed") {
    return (
      `[REPAIR ROLLBACK FAILED] ${path} increased diagnostic errors, but automatic restore failed: ` +
      `${rollback.message}. Stop editing this file. ` +
      (revertOffered
        ? "`workspace_revert` with scope=last_transaction undoes this edit."
        : "Tell the user: Restore checkpoint on an earlier message undoes the edit (only the user can do that).")
    );
  }
  if (rollback.state === "off") {
    return (
      `[REPAIR ROLLBACK OFF] ${path} increased diagnostic errors ` +
      `(${rollback.baselineErrors} → ${rollback.errors}); the automatic rollback budget for this file is used up, ` +
      "so the edit stays on disk. Fix the errors listed below."
    );
  }
  const parts = [
    `[REPAIR ROLLBACK] ${path} was restored because this edit increased diagnostic errors ` +
      `(${rollback.baselineErrors} → ${rollback.rejectedErrors}).`
  ];
  if (rollback.repeat) {
    parts.push(
      "This is the SAME error as an earlier rollback of this file — the same fix will fail again. " +
        "Change the approach, not just the wording."
    );
  }
  const report = rollback.rejectedReport?.trim();
  if (report) parts.push(`The rejected edit failed with:\n${report}`);
  if (rollback.rejectedRegion) {
    parts.push(`Rejected edit (lines as you wrote them, now undone):\n${rollback.rejectedRegion}`);
  }
  parts.push(
    report
      ? "Fix exactly these errors and send the edit again. These diagnostics are from the rejected edit. " +
          "The file on disk is the previous version."
      : "Fix the edit you just sent and send it again. The file on disk is the previous version."
  );
  return parts.join("\n");
}

/** The text appended to a write result; empty when the report has nothing to say. */
export function renderRepairReport(report: RepairReport): string {
  const { path } = report;
  const parts: string[] = [];
  if (report.rollback) parts.push(renderRollback(path, report.rollback, report.revertOffered));
  const delta = report.delta
    ? `errors ${report.delta.baseline} → ${report.delta.errors}; the edit is kept`
    : "";
  if (report.errors !== undefined) {
    // One voice per edit: the count and the fix request travel together.
    parts.push(
      `[DIAGNOSTICS] ${path} has errors after this edit${delta ? ` (${delta})` : ""}:\n${report.errors}\n` +
        "Fix these now, unless the next edit of this change adds what they refer to."
    );
  } else if (delta) {
    parts.push(
      `[DIAGNOSTICS DELTA] ${path}: ${delta} (later steps of a multi-file change may resolve them).`
    );
  }
  if (report.stall) {
    parts.push(
      `[REPAIR STALL] The same errors persisted after ${report.stall.attempts} attempts on ${path}. ` +
        "Try a different approach: re-read the lines the errors name and change a smaller part, " +
        "or rewrite the file cleanly in one go."
    );
    if (report.stall.best) {
      parts.push(
        `[REPAIR HINT] A version of ${path} saved earlier in this run had fewer errors (${report.stall.best.errorCount}); ` +
          "rewriting from that state may be quicker than patching this one." +
          (report.revertOffered
            ? ` To start this file over instead, \`workspace_revert\` with scope=current_submit and paths=["${path}"] returns it to how it was before this request.`
            : "")
      );
    }
  }
  return parts.length > 0 ? `\n\n${parts.join("\n\n")}` : "";
}
