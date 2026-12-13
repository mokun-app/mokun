/**
 * Pure status-bar helpers for the workspace editor: cursor label,
 * indentation and line-ending detection (VS Code-style guesses from the
 * file's own text), and the saving indicator copy.
 */

import { uiText } from "../../i18n/ui-text.js";

export type EndOfLine = "\n" | "\r\n";

export interface IndentStyle {
  kind: "spaces" | "tabs";
  size: number;
}

export const DEFAULT_INDENT: IndentStyle = { kind: "spaces", size: 2 };

/** Lines sampled for detection — enough for a stable guess, cheap on big files. */
const SAMPLE_LINES = 2000;

/** Dominant line ending; LF when the file has none or ties. */
export function detectEol(text: string): EndOfLine {
  let crlf = 0;
  let lf = 0;
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
    if (index > 0 && text[index - 1] === "\r") crlf += 1;
    else lf += 1;
    if (crlf + lf >= SAMPLE_LINES) break;
  }
  return crlf > lf ? "\r\n" : "\n";
}

export function eolLabel(eol: EndOfLine): "LF" | "CRLF" {
  return eol === "\r\n" ? "CRLF" : "LF";
}

/**
 * Indentation guess: tabs when tab-indented lines dominate; otherwise the
 * most common positive delta between consecutive space-indented lines (the
 * VS Code heuristic), falling back to `fallback`.
 */
export function detectIndentation(
  text: string,
  fallback: IndentStyle = DEFAULT_INDENT
): IndentStyle {
  const lines = text.split(/\r?\n/, SAMPLE_LINES);
  let tabLines = 0;
  let spaceLines = 0;
  const deltas = new Map<number, number>();
  let previous = 0;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    if (line.startsWith("\t")) {
      tabLines += 1;
      continue;
    }
    const spaces = /^ */.exec(line)?.[0].length ?? 0;
    if (spaces > 0) spaceLines += 1;
    const delta = Math.abs(spaces - previous);
    // Odd one-space deltas are usually JSDoc continuation (` * `), not indent.
    if (delta >= 2 && delta <= 8) deltas.set(delta, (deltas.get(delta) ?? 0) + 1);
    previous = spaces;
  }
  if (tabLines > spaceLines && tabLines > 0) return { kind: "tabs", size: fallback.size };
  if (spaceLines === 0) return fallback;
  let best = fallback.size;
  let bestCount = 0;
  for (const [delta, count] of deltas) {
    if (count > bestCount || (count === bestCount && delta < best)) {
      best = delta;
      bestCount = count;
    }
  }
  return { kind: "spaces", size: bestCount > 0 ? best : fallback.size };
}

export function indentLabel(indent: IndentStyle): string {
  return indent.kind === "tabs"
    ? uiText("editor.status.tabSize", { size: indent.size })
    : uiText("editor.status.spaces", { size: indent.size });
}

export function cursorLabel(info: {
  line: number;
  column: number;
  selectedChars: number;
  selectionCount: number;
}): string {
  const position = { line: info.line, column: info.column };
  if (info.selectionCount > 1) {
    return info.selectedChars > 0
      ? uiText("editor.status.cursorSelectionsSelected", {
          ...position,
          count: info.selectionCount,
          selected: info.selectedChars
        })
      : uiText("editor.status.cursorSelections", { ...position, count: info.selectionCount });
  }
  return info.selectedChars > 0
    ? uiText("editor.status.cursorSelected", { ...position, selected: info.selectedChars })
    : uiText("editor.status.cursor", position);
}

export type SaveIndicator = "saving" | "saved" | "dirty" | "idle";

export function saveIndicatorLabel(state: SaveIndicator): string | null {
  switch (state) {
    case "saving":
      return uiText("editor.status.saving");
    case "saved":
      return uiText("editor.status.saved");
    case "dirty":
      return uiText("editor.status.unsaved");
    default:
      return null;
  }
}
