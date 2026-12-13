import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

import { projectStatePath } from "../../project-state/project-state-dir.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** The soak log's name inside a project's state dir. */
export const EVIDENCE_DIFF_LOG_ENTRY = "evidence-diff.log";

/**
 * Append to the soak log. Soaks own their own on/off switch
 * (`MOKUN_CHANNEL_SOAK`, `MOKUN_PORTABLE_OCR_SOAK`). Never throws: diagnostics
 * must not break a live run.
 */
export async function appendEvidenceDiffLine(
  workspaceRoot: string,
  message: string
): Promise<void> {
  try {
    const log = projectStatePath(workspaceRoot, EVIDENCE_DIFF_LOG_ENTRY);
    await mkdir(path.dirname(log), { recursive: true });
    await appendFile(log, `${new Date().toISOString()} ${message}\n`);
  } catch (error) {
    // best-effort — diagnostics must never break the run
    noteSuppressedError("diff-recorder.appendEvidenceDiffLine", error);
  }
}
