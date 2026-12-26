/**
 * The Begin/End Patch envelope as text: its operations and hunks, and the one
 * shape of a patch error.
 */

import { truncate } from "../../utils/text-utils.js";

export interface PatchHunk {
  oldText: string;
  newText: string;
}

export type WorkspacePatchOperation =
  | { kind: "add"; path: string; content: string }
  | { kind: "delete"; path: string }
  | { kind: "update"; path: string; hunks: PatchHunk[]; moveTo?: string };

export interface ParsedWorkspacePatch {
  operations: WorkspacePatchOperation[];
}

const BEGIN = "*** Begin Patch";
const END = "*** End Patch";
const OP_HEADER_RE = /^\*\*\* (Add|Delete|Update) File:\s*(.+)$/;
const MOVE_RE = /^\*\*\* Move to:\s*(.+)$/;

const OPERATION_FORMS =
  "`*** Add File: <path>` (+ content lines), `*** Delete File: <path>`, or `*** Update File: <path>` followed by `@@` hunks";

/** Longest offending line quoted back to the model. @provenance design */
const QUOTED_LINE_CHARS = 120;

/**
 * The one shape of a patch failure: what is wrong, where (path, 1-based patch
 * line or hunk), the offending text, and the form that is accepted.
 */
export function patchError(
  problem: string,
  where: { path?: string; line?: number; hunk?: number; text?: string; expected?: string }
): Error {
  const at = [
    where.path !== undefined ? `file ${where.path}` : "",
    where.hunk !== undefined ? `hunk ${where.hunk}` : "",
    where.line !== undefined ? `patch line ${where.line}` : ""
  ].filter(Boolean);
  const quoted = where.text !== undefined ? `: "${truncate(where.text, QUOTED_LINE_CHARS)}"` : "";
  return new Error(
    `workspace_replace patch ${problem}${at.length ? ` (${at.join(", ")}${quoted})` : ""}.` +
      (where.expected ? ` Expected: ${where.expected}.` : "")
  );
}

function cleanPatchPath(value: string, line: number, raw: string): string {
  const cleaned = value.trim().replace(/^['"]|['"]$/g, "");
  if (!cleaned) {
    throw patchError("contains an empty path", {
      line,
      text: raw,
      expected: "a file path after the colon"
    });
  }
  return cleaned;
}

interface PatchLine {
  text: string;
  /** 1-based patch line. */
  line: number;
}

interface HunkGroup {
  lines: string[];
  /** 1-based patch line of its `@@`. */
  line: number;
}

/** The body lines of an update split at its `@@` markers. */
function groupHunks(body: PatchLine[], path: string): HunkGroup[] {
  const hunkGroups: HunkGroup[] = [];
  let current: HunkGroup | null = null;
  for (const { text, line } of body) {
    if (text.startsWith("@@")) {
      current = { lines: [], line };
      hunkGroups.push(current);
      continue;
    }
    if (!current) {
      if (text.trim()) {
        throw patchError("update content must start with @@", {
          path,
          line,
          text,
          expected: "an `@@` line before the first context, `-` or `+` line"
        });
      }
      continue;
    }
    current.lines.push(text);
  }
  return hunkGroups;
}

/** One hunk's context, removed and added lines as the text it matches and the text it leaves. */
function parseHunk(group: HunkGroup, hunkIndex: number, path: string): PatchHunk {
  const oldLines: string[] = [];
  const newLines: string[] = [];
  for (const line of group.lines) {
    if (line === "\\ No newline at end of file") continue;
    if (line.startsWith("+")) newLines.push(line.slice(1));
    else if (line.startsWith("-")) oldLines.push(line.slice(1));
    else {
      const context = line.startsWith(" ") ? line.slice(1) : line;
      oldLines.push(context);
      newLines.push(context);
    }
  }
  const oldText = oldLines.join("\n");
  const newText = newLines.join("\n");
  if (!oldText) {
    throw patchError("update hunk has nothing to match", {
      path,
      hunk: hunkIndex + 1,
      line: group.line,
      expected: "at least one context (space-prefixed) or `-` removed line after `@@`"
    });
  }
  return { oldText, newText };
}

/** `firstLine`: 1-based patch line of `lines[0]`, so every failure can name its line. */
function parseUpdateBody(
  lines: string[],
  firstLine: number,
  path: string
): { hunks: PatchHunk[]; moveTo?: string } {
  let moveTo: string | undefined;
  const body: PatchLine[] = [];
  for (const [offset, line] of lines.entries()) {
    const move = MOVE_RE.exec(line);
    if (move?.[1]) {
      if (moveTo) {
        throw patchError("has more than one Move to directive", {
          path,
          line: firstLine + offset,
          text: line,
          expected: "at most one `*** Move to: <path>` per update"
        });
      }
      moveTo = cleanPatchPath(move[1], firstLine + offset, line);
      continue;
    }
    body.push({ text: line, line: firstLine + offset });
  }

  const hunks = groupHunks(body, path).map((group, hunkIndex) => parseHunk(group, hunkIndex, path));

  if (hunks.length === 0 && !moveTo) {
    throw patchError("update needs at least one @@ hunk or a Move to", {
      path,
      line: firstLine - 1,
      expected: "`@@` then context / `-` / `+` lines, or `*** Move to: <path>`"
    });
  }
  return { hunks, ...(moveTo ? { moveTo } : {}) };
}

/** Whether a patch text names at least one file operation; a bare envelope or header stub carries no edit. */
export function patchNamesAFile(raw: string): boolean {
  return raw.split(/\r?\n/).some((line) => OP_HEADER_RE.test(line));
}

/** Parse the deterministic Begin/End Patch envelope without touching disk. */
export function parseWorkspacePatch(raw: string): ParsedWorkspacePatch {
  const lines = raw.trimEnd().replace(/\r\n?/g, "\n").split("\n");
  if (lines[0]?.trim() !== BEGIN || lines.at(-1)?.trim() !== END) {
    throw patchError(`must start with "${BEGIN}" and end with "${END}"`, {
      line: lines[0]?.trim() !== BEGIN ? 1 : lines.length,
      text: lines[0]?.trim() !== BEGIN ? (lines[0] ?? "") : (lines.at(-1) ?? ""),
      expected: `first line "${BEGIN}", last line "${END}"`
    });
  }

  const operations: WorkspacePatchOperation[] = [];
  let index = 1;
  while (index < lines.length - 1) {
    if (!lines[index]?.trim()) {
      index += 1;
      continue;
    }
    const header = OP_HEADER_RE.exec(lines[index] ?? "");
    if (!header?.[1] || !header[2]) {
      throw patchError("has an invalid operation header", {
        line: index + 1,
        text: lines[index] ?? "",
        expected: OPERATION_FORMS
      });
    }
    const kind = header[1].toLowerCase() as "add" | "delete" | "update";
    const target = cleanPatchPath(header[2], index + 1, lines[index] ?? "");
    index += 1;
    const bodyStart = index + 1;
    const body: string[] = [];
    while (index < lines.length - 1 && !OP_HEADER_RE.test(lines[index] ?? "")) {
      body.push(lines[index] ?? "");
      index += 1;
    }

    if (kind === "add") {
      const invalid = body.findIndex((line) => line.length > 0 && !line.startsWith("+"));
      if (invalid >= 0) {
        throw patchError("add lines must start with +", {
          path: target,
          line: bodyStart + invalid,
          text: body[invalid] ?? "",
          expected: "every content line of an Add File prefixed with `+`"
        });
      }
      operations.push({
        kind,
        path: target,
        content: body.map((line) => (line.startsWith("+") ? line.slice(1) : line)).join("\n")
      });
      continue;
    }
    if (kind === "delete") {
      if (body.some((line) => line.trim())) {
        const stray = body.findIndex((line) => line.trim());
        throw patchError("delete must not contain body lines", {
          path: target,
          line: bodyStart + stray,
          text: body[stray] ?? "",
          expected: "`*** Delete File: <path>` alone; use Update File to change content"
        });
      }
      operations.push({ kind, path: target });
      continue;
    }
    operations.push({ kind, path: target, ...parseUpdateBody(body, bodyStart, target) });
  }
  if (operations.length === 0) {
    throw patchError("contains no operations", { expected: OPERATION_FORMS });
  }
  return { operations };
}

export function workspacePatchPaths(parsed: ParsedWorkspacePatch): string[] {
  const paths: string[] = [];
  for (const operation of parsed.operations) {
    paths.push(operation.path);
    if (operation.kind === "update" && operation.moveTo) paths.push(operation.moveTo);
  }
  return [...new Set(paths)];
}
