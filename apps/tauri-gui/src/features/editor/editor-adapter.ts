/**
 * Editor engine boundary: the workspace editor depends on this interface,
 * never on CodeMirror types. The CodeMirror 6 implementation lives in the
 * sibling `editor-codemirror.ts` / `editor-theme.ts` / `editor-languages.ts`
 * modules; swapping engines (or stubbing in tests) means replacing
 * `codeMirrorEngine`, not feature code.
 *
 * One engine view hosts many documents: each open tab owns its own document
 * state (text, undo history, selection, scroll, language), swapped in and out
 * by id, so switching tabs never loses history.
 */

import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { EndOfLine, IndentStyle } from "./editor-status.js";
import { createCodeMirrorHandle, describeCodeMirrorLanguage } from "./editor-codemirror.js";

export interface EditorDocumentInit {
  text: string;
  /** File name (or path) — drives syntax highlighting. */
  fileName: string;
  eol: EndOfLine;
  indent: IndentStyle;
}

export interface EditorCursorInfo {
  /** 1-based line of the primary cursor. */
  line: number;
  /** 1-based column of the primary cursor. */
  column: number;
  /** Characters selected across all ranges. */
  selectedChars: number;
  /** 1-based first and last line of the main selection; null for a bare cursor. */
  selectedLines: { first: number; last: number } | null;
  /** Number of selection ranges (multi-cursor). */
  selectionCount: number;
}

export interface EditorCreateOptions {
  mode: ThemeMode;
  readOnly: boolean;
  wordWrap: boolean;
  /** Content of `docId` changed; `dirty` compares against its clean baseline. */
  onDocChange: (docId: string, dirty: boolean) => void;
  onCursorChange: (info: EditorCursorInfo) => void;
  /** Mod-S inside the editor. */
  onSave: () => void;
  /** Mod-L inside the editor: to the message field, with the selected lines if there are any. */
  onToChat?: (selectedLines: EditorCursorInfo["selectedLines"]) => void;
}

export type EditorCommand = "find" | "findReplace" | "gotoLine" | "toggleComment";

export interface EditorHandle {
  /**
   * Shows `docId`, creating its state from `init()` the first time. Other
   * documents keep their text, undo history, selection and scroll.
   */
  showDocument(docId: string, init: () => EditorDocumentInit): void;
  hasDocument(docId: string): boolean;
  /**
   * Replaces a document's text with a minimal change (cursor kept where the
   * text around it is unchanged). `markClean` resets the dirty baseline.
   */
  replaceContent(docId: string, text: string, options?: { markClean?: boolean }): void;
  /**
   * Sets the clean baseline (after a save): `cleanText` when given (the text
   * that was written — typing during the save stays dirty), else the current text.
   */
  markClean(docId: string, cleanText?: string): void;
  isDirty(docId: string): boolean;
  /** Text of `docId` (default: the shown document) with its own line endings. */
  getContent(docId?: string): string;
  /** Follows a rename/move; keeps history and re-resolves the language. */
  renameDocument(from: string, to: string, fileName: string): void;
  closeDocument(docId: string): void;
  setReadOnly(readOnly: boolean): void;
  setWordWrap(wordWrap: boolean): void;
  setMode(mode: ThemeMode): void;
  runCommand(command: EditorCommand): void;
  /**
   * Selects 1-based lines `line`…`endLine` (clamped to the document) of the
   * shown document and scrolls them to the centre.
   */
  revealLines(line: number, endLine?: number): void;
  focus(): void;
  destroy(): void;
}

export interface EditorEngine {
  create(container: HTMLElement, options: EditorCreateOptions): EditorHandle;
  /** Human language name for the status bar ("TypeScript", "Plain Text"). */
  describeLanguage(fileName: string): string;
}

export const codeMirrorEngine: EditorEngine = {
  create: createCodeMirrorHandle,
  describeLanguage: describeCodeMirrorLanguage
};
