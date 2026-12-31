/** The text selected in a terminal, where its button stands, and the file it goes to a chat as. */

import type { Terminal } from "@xterm/xterm";
import { uiText } from "../../i18n/ui-text.js";

export interface TerminalSelection {
  text: string;
  /** Just below the selection's end, in the screen's own pixels. */
  left: number;
  top: number;
}

/** What is selected on `term`'s screen now; null for nothing or only blanks. */
export function readTerminalSelection(
  term: Terminal,
  screen: HTMLElement
): TerminalSelection | null {
  const text = term.getSelection().trimEnd();
  const range = term.getSelectionPosition();
  if (text.trim().length === 0 || !range) return null;
  // xterm counts both from 0 here, whatever its typings say.
  const row = range.end.y - term.buffer.active.viewportY + 1;
  return {
    text,
    left: (range.end.x * screen.clientWidth) / term.cols,
    top: (row * screen.clientHeight) / term.rows
  };
}

/** Keeps a button of `size` inside `room`: a selection may end below or right of what is visible. */
export function placeInside(at: number, size: number, room: number): number {
  return Math.max(0, Math.min(at, room - size));
}

/** The selection as an attachment, named after how much it holds. */
export function terminalSelectionFile(text: string): File {
  const lines = text.split("\n").length;
  return new File([text], uiText("inspector.terminal.selectionName", { count: lines }), {
    type: "text/plain"
  });
}
