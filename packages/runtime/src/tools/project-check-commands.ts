/** The check commands the winning project instruction file lists. */

import { resolveProjectFile } from "./project-instruction-files.js";
import { MAX_PROJECT_CHARS, readBounded } from "./project-instruction-read.js";

/**
 * Shell commands an AGENTS.md lists (sh fences and backticked bullets), in
 * file order, whatever the headings say — "Tests", "Prüfungen" or "テスト"
 * alike. Raw lines only: the command allowlist + can-run in
 * `resolveProjectTestCommand` decide which one is a check.
 */
export function extractAgentsMdCheckCommands(markdown: string): string[] {
  const commands: string[] = [];
  const lines = markdown.split(/\r?\n/);
  let fenceLang: string | null = null;

  for (const line of lines) {
    if (fenceLang === null && /^#{1,6}\s+/.test(line)) continue;

    const open = line.match(/^```(\w*)/);
    if (open && fenceLang === null) {
      fenceLang = open[1] ?? "";
      continue;
    }
    if (fenceLang !== null && /^```/.test(line)) {
      fenceLang = null;
      continue;
    }
    if (fenceLang !== null) {
      if (!fenceLang || /^(bash|sh|shell|zsh)$/i.test(fenceLang)) {
        const cmd = line.trim().replace(/^\$\s+/, "");
        if (cmd && !cmd.startsWith("#")) commands.push(cmd);
      }
      continue;
    }

    const bullet = line.match(/^\s*[-*]\s+`([^`]+)`/);
    const listed = bullet?.[1]?.trim();
    if (listed) commands.push(listed);
  }
  return commands;
}

/** Checks from the winning project instruction file (not global / nested catalog). */
export function loadProjectCheckCommands(workspaceRoot: string): string[] {
  const file = resolveProjectFile(workspaceRoot);
  if (!file) return [];
  return extractAgentsMdCheckCommands(readBounded(file, MAX_PROJECT_CHARS, workspaceRoot));
}
