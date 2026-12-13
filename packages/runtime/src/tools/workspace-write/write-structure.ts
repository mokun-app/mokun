/**
 * Write-structure hygiene helpers (tools layer).
 *
 * Assessment is advisory: the file is written, issues ride on the tool result
 * so the model can fix in place. Hard Safety Guard stays elsewhere.
 */

export interface WriteStructureAssessment {
  issues: string[];
  /** Model-facing warning when issues.length > 0. */
  warning?: string;
}

/** Build the advisory that rides on a successful write tool result. */
export function buildWriteStructureWarning(relativePath: string, issues: string[]): string {
  const detail = issues.slice(0, 4).join(" ");
  return (
    `[WRITE STRUCTURE] Wrote "${relativePath}" with structural issues: ${detail} ` +
    "The file is on disk — fix the reported spots in place with a targeted edit " +
    "(rewrite the whole file only if it is corrupted)."
  );
}

export function assessToWarning(relativePath: string, issues: string[]): WriteStructureAssessment {
  if (issues.length === 0) return { issues: [] };
  return { issues, warning: buildWriteStructureWarning(relativePath, issues) };
}
