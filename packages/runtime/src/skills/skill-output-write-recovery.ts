/**
 * Recovery hints when a substantial deliverable is written to skill_output/tmp/
 * instead of the intended build source path under skill_output/.
 */

import { SKILL_OUTPUT_TMP_DIR, skillOutputRelPath } from "./skill-output-paths.js";

export function isSkillOutputTmpPath(logicalPath: string): boolean {
  const norm = logicalPath.replace(/\\/g, "/").replace(/^\.\//, "");
  return new RegExp(`^${SKILL_OUTPUT_TMP_DIR.replace(/\//g, "\\/")}\\/[^/]+\\.html$`, "i").test(
    norm
  );
}

/** True when HTML looks like a full deliverable draft, not a tiny scratch note. */
export function looksLikeSubstantialHtmlDeliverable(content: string): boolean {
  if (!/<!DOCTYPE\s+html/i.test(content)) return false;
  const lineCount = content.split("\n").length;
  const sectionMarkers = content.match(/<(?:section|article|main)\b/gi)?.length ?? 0;
  if (lineCount < 12 && sectionMarkers < 3) return false;
  if (lineCount >= 80) return true;
  if (sectionMarkers >= 3) return true;
  return lineCount >= 25;
}

/** Deliverable name for a promoted scratch file (`tmp/starter-foo.html` → `foo`). */
export function suggestSrcNameFromTmpPath(tmpPath: string): string {
  const base = tmpPath.replace(/^.*\//, "").replace(/\.html$/i, "");
  return base.replace(/^starter(?:-|$)/, "") || "deliverable";
}

/**
 * Declares on a successful scratch write where the deliverable belongs; the
 * airlock turns the field into the `skill_output_tmp_write` outcome note.
 */
export function appendTmpSkillOutputWriteRecovery(
  logicalPath: string,
  content: string,
  resultText: string
): string {
  if (!isSkillOutputTmpPath(logicalPath) || !looksLikeSubstantialHtmlDeliverable(content)) {
    return resultText;
  }
  const target = skillOutputRelPath(`${suggestSrcNameFromTmpPath(logicalPath)}.html`);
  try {
    const parsed = JSON.parse(resultText) as Record<string, unknown>;
    return JSON.stringify({ ...parsed, skill_output_recovery: { path: logicalPath, target } });
  } catch {
    return resultText;
  }
}
