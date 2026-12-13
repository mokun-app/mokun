import { readFile } from "node:fs/promises";
import path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const MAX_SOURCE_CHARS = 30_000; // @provenance cap

/** Inline markup removed from a candidate line; what is left must still be text. */
function plainText(line: string): string {
  return line
    .replace(/^\s{0,3}#{1,6}\s*/, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, " ")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Prose carries at least one letter or digit; rules, fences and bare symbols do not. */
function isProse(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/** Lines that can state a goal: outside comments, front matter and code fences, not table rows. */
function candidateLines(raw: string): string[] {
  const body = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^(?:\u{FEFF})?---\r?\n[\s\S]*?\r?\n---/u, "");
  const lines: string[] = [];
  let inFence = false;
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || trimmed.startsWith("|")) continue;
    lines.push(trimmed);
  }
  return lines;
}

/**
 * The goal line a spec states about itself, read from structure only: the
 * first top-level `#` heading of the first readable spec, else its first line
 * of real prose (markup, comments, badges, code and tables never qualify).
 * Section headings are never sorted into "goals" / "acceptance" / "non-goals"
 * by their words — that would need a per-language word table, and the model
 * reads the spec itself.
 */
export async function readSpecGoal(
  workspaceRoot: string,
  sourcePaths: readonly string[]
): Promise<string | undefined> {
  for (const relPath of sourcePaths.slice(0, 6)) {
    let raw: string;
    try {
      raw = (await readFile(path.join(workspaceRoot, relPath), "utf8")).slice(0, MAX_SOURCE_CHARS);
    } catch (error) {
      noteSuppressedError("spec-distill.readSpecGoal", error, "probe");
      continue;
    }
    const lines = candidateLines(raw);
    const headings = lines.filter((line) => /^#\s+\S/.test(line)).map(plainText);
    const goal = headings.find(isProse) ?? lines.map(plainText).find(isProse);
    if (goal) return goal;
  }
  return undefined;
}
