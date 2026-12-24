import { fileLines } from "../workspace-write/diff.js";

export interface IndentationParams {
  anchorLine: number;
  includeHeader?: boolean;
}

function getIndentationLevel(line: string): number {
  const match = line.match(/^(\s*)/);
  return match ? (match[1]?.length ?? 0) : 0;
}

export interface IndentationBlockResult {
  content: string;
  /** 1-based start line in the source file. */
  startLine: number;
  /** 1-based end line (exclusive upper bound converted to inclusive for callers). */
  endLine: number;
}

/**
 * Semantic code block extraction based on indentation levels (Roo-Code style).
 * `anchorLine` is a 1-based absolute line number in `content` (full file).
 */
export function extractIndentationBlockRange(
  content: string,
  anchorLine: number,
  options: IndentationParams
): IndentationBlockResult {
  const lines = fileLines(content);
  const totalLines = lines.length;

  const clampedAnchor = Math.max(0, Math.min(anchorLine - 1, totalLines - 1));
  const anchorIndent = getIndentationLevel(lines[clampedAnchor] ?? "");

  let start = clampedAnchor;
  let end = clampedAnchor + 1;

  for (let i = clampedAnchor - 1; i >= 0; i--) {
    const lineStr = lines[i] ?? "";
    const indent = getIndentationLevel(lineStr);
    if (indent <= anchorIndent && lineStr.trim().length > 0) {
      start = i + 1;
      break;
    }
    if (i === 0) start = 0;
  }

  for (let i = clampedAnchor + 1; i < totalLines; i++) {
    const lineStr = lines[i] ?? "";
    const indent = getIndentationLevel(lineStr);
    if (indent <= anchorIndent && lineStr.trim().length > 0) {
      end = i;
      break;
    }
    if (i === totalLines - 1) end = i + 1;
  }

  let headerStart = start;
  if (options.includeHeader && start > 0) {
    for (let i = start - 1; i >= Math.max(0, start - 50); i--) {
      const trimmed = (lines[i] ?? "").trim();
      if (
        trimmed.startsWith("import ") ||
        trimmed.startsWith("require(") ||
        trimmed.startsWith("from ") ||
        trimmed.startsWith("#include") ||
        trimmed.startsWith("#pragma")
      ) {
        headerStart = i;
      } else {
        break;
      }
    }
  }

  const sliceStart = options.includeHeader ? headerStart : start;
  return {
    content: lines.slice(sliceStart, end).join("\n"),
    startLine: sliceStart + 1,
    endLine: end
  };
}
