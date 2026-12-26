const MARKER_RE = /^\s*---\s*MOKUN LLM RECOVERY\s*---\s*$/gim;

const SECTION_RE = /^\s*(BLOCKING|ADVISORY|NEXT)\b[^:]*:\s*(.*)$/i;

const ITEM_RE = /^\s*(?:[-*•]|\d+[.)])\s+(\S.*)?$/;

export interface SkillRecoveryReport {
  blocking: string[];
  advisory: string[];
  next: string[];
}

/** The script's structured report, or null when it printed no recovery block. */
export function parseSkillRecoveryReport(output: string): SkillRecoveryReport | null {
  const parts = output.split(MARKER_RE);
  if (parts.length < 2) return null;
  // The last block wins: a script that reruns its checks prints the final verdict last.
  const body = parts[parts.length - 1]!.split(/\r?\n/);

  const report: SkillRecoveryReport = { blocking: [], advisory: [], next: [] };
  let section: keyof SkillRecoveryReport | null = null;
  for (const raw of body) {
    const line = raw.trim();
    if (!line) continue;
    const header = SECTION_RE.exec(line);
    if (header) {
      section = header[1]!.toLowerCase() as keyof SkillRecoveryReport;
      const inline = header[2]!.trim();
      // `BLOCKING (0):` carries a count, never an item; ADVISORY/NEXT may carry one-line prose.
      if (inline && section !== "blocking") report[section].push(inline);
      continue;
    }
    if (!section) continue;
    const item = ITEM_RE.exec(raw);
    if (item) {
      report[section].push((item[1] ?? "").trim());
    } else if (section !== "blocking") {
      report[section].push(line);
    }
  }
  return {
    blocking: [...new Set(report.blocking)],
    advisory: [...new Set(report.advisory)],
    next: [...new Set(report.next)]
  };
}

/** Shell-result classification for a command whose output may carry the contract block. */
export function interpretSkillBuildShellResult(
  _command: string,
  exitCode: number,
  output: string
): { isError: boolean; message?: string; blockingOpen: boolean } {
  const report = parseSkillRecoveryReport(output);
  if (!report) return { isError: exitCode !== 0, blockingOpen: false };
  // The script ran and reported through the contract — that is a result, not a
  // crashed command; the recovery obligation carries the open items.
  if (report.blocking.length > 0) {
    return {
      isError: false,
      message: `skill script reported ${report.blocking.length} blocking item(s)`,
      blockingOpen: true
    };
  }
  return { isError: false, blockingOpen: false };
}
