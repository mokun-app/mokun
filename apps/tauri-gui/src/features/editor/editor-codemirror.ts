/**
 * CodeMirror 6 implementation of the `editor-adapter.ts` boundary. One
 * `EditorView` swaps per-document `EditorState`s (text, undo history,
 * selection, language) keyed by the owner's document id; scroll positions
 * are snapshotted on swap. View-wide preferences (theme, word wrap,
 * read-only) live in compartments and are re-applied to whichever state is
 * shown. Keymaps follow VS Code where CodeMirror's defaults differ.
 */

import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  toggleComment
} from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit
} from "@codemirror/language";
import {
  gotoLine,
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap
} from "@codemirror/search";
import {
  Compartment,
  EditorState,
  type Extension,
  type StateEffect,
  type Text
} from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection
} from "@codemirror/view";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type {
  EditorCommand,
  EditorCreateOptions,
  EditorCursorInfo,
  EditorDocumentInit,
  EditorHandle
} from "./editor-adapter.js";
import { loadLanguageSupport } from "./editor-languages.js";
import { editorThemeExtension } from "./editor-theme.js";

export { describeCodeMirrorLanguage } from "./editor-languages.js";

interface StoredDocument {
  state: EditorState;
  /** Clean baseline (the text last loaded or saved). */
  baseline: Text;
  scroll: StateEffect<unknown> | null;
  fileName: string;
  /** Guards late language loads after a rename. */
  languageToken: number;
}

/**
 * Smallest single replacement turning `before` into `after` (common prefix
 * and suffix kept), so external reloads keep the cursor where the text
 * around it did not change.
 */
export function minimalReplacement(
  before: string,
  after: string
): { from: number; to: number; insert: string } | null {
  if (before === after) return null;
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  let endBefore = before.length;
  let endAfter = after.length;
  while (
    endBefore > start &&
    endAfter > start &&
    before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)
  ) {
    endBefore -= 1;
    endAfter -= 1;
  }
  return { from: start, to: endBefore, insert: after.slice(start, endAfter) };
}

function cursorInfo(state: EditorState): EditorCursorInfo {
  const main = state.selection.main;
  const line = state.doc.lineAt(main.head);
  return {
    line: line.number,
    column: main.head - line.from + 1,
    selectedChars: state.selection.ranges.reduce((sum, range) => sum + (range.to - range.from), 0),
    selectedLines: main.empty
      ? null
      : {
          first: state.doc.lineAt(main.from).number,
          // A selection that ends at a line's start leaves that line out.
          last: state.doc.lineAt(Math.max(main.from, main.to - 1)).number
        },
    selectionCount: state.selection.ranges.length
  };
}

class CodeMirrorHandle implements EditorHandle {
  private readonly theme = new Compartment();
  private readonly wrap = new Compartment();
  private readonly readOnlyCompartment = new Compartment();
  private readonly language = new Compartment();
  private readonly view: EditorView;
  private readonly docs = new Map<string, StoredDocument>();
  private activeId: string | null = null;
  private mode: ThemeMode;
  private wordWrap: boolean;
  private readOnly: boolean;
  private nextToken = 1;

  constructor(
    container: HTMLElement,
    private readonly options: EditorCreateOptions
  ) {
    this.mode = options.mode;
    this.wordWrap = options.wordWrap;
    this.readOnly = options.readOnly;
    this.view = new EditorView({
      state: this.createState({
        text: "",
        fileName: "",
        eol: "\n",
        indent: { kind: "spaces", size: 2 }
      }),
      parent: container
    });
  }

  private preferences(): Extension {
    return [
      this.theme.of(editorThemeExtension(this.mode)),
      this.wrap.of(this.wordWrap ? EditorView.lineWrapping : []),
      this.readOnlyCompartment.of(EditorState.readOnly.of(this.readOnly))
    ];
  }

  private createState(init: EditorDocumentInit): EditorState {
    const indent = init.indent.kind === "tabs" ? "\t" : " ".repeat(init.indent.size);
    return EditorState.create({
      doc: init.text,
      extensions: [
        lineNumbers(),
        foldGutter(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ activateOnTyping: true }),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        EditorState.lineSeparator.of(init.eol),
        EditorState.tabSize.of(init.indent.size),
        indentUnit.of(indent),
        keymap.of([
          { key: "Mod-s", preventDefault: true, run: () => (this.options.onSave(), true) },
          {
            key: "Mod-l",
            run: ({ state }) => {
              this.options.onToChat?.(cursorInfo(state).selectedLines);
              return this.options.onToChat !== undefined;
            }
          },
          // VS Code: Ctrl+G is Go to Line on every platform (Cmd+G stays Find Next on macOS).
          { key: "Ctrl-g", preventDefault: true, run: gotoLine },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          ...completionKeymap,
          indentWithTab
        ]),
        this.language.of([]),
        this.preferences(),
        EditorView.updateListener.of((update) => {
          if (this.activeId === null) return;
          const id = this.activeId;
          if (update.docChanged) {
            const stored = this.docs.get(id);
            if (stored) this.options.onDocChange(id, !update.state.doc.eq(stored.baseline));
          }
          if (update.docChanged || update.selectionSet) {
            this.options.onCursorChange(cursorInfo(update.state));
          }
        })
      ]
    });
  }

  /** Current state of `docId` — live from the view when it is shown. */
  private stateOf(docId: string): EditorState | null {
    if (docId === this.activeId) return this.view.state;
    return this.docs.get(docId)?.state ?? null;
  }

  private stash(): void {
    if (this.activeId === null) return;
    const stored = this.docs.get(this.activeId);
    if (!stored) return;
    stored.state = this.view.state;
    stored.scroll = this.view.scrollSnapshot();
  }

  private loadLanguage(docId: string): void {
    const stored = this.docs.get(docId);
    if (!stored) return;
    const token = this.nextToken++;
    stored.languageToken = token;
    void loadLanguageSupport(stored.fileName).then((support) => {
      const current = this.docs.get(docId);
      if (!current || current.languageToken !== token) return;
      const effects = this.language.reconfigure(support ?? []);
      if (docId === this.activeId) this.view.dispatch({ effects });
      else current.state = current.state.update({ effects }).state;
    });
  }

  showDocument(docId: string, init: () => EditorDocumentInit): void {
    if (docId === this.activeId && this.docs.has(docId)) return;
    this.stash();
    let stored = this.docs.get(docId);
    if (!stored) {
      const value = init();
      const state = this.createState(value);
      stored = {
        state,
        baseline: state.doc,
        scroll: null,
        fileName: value.fileName,
        languageToken: 0
      };
      this.docs.set(docId, stored);
      this.loadLanguage(docId);
    }
    this.activeId = docId;
    this.view.setState(stored.state);
    // Preferences may have changed while this document was hidden.
    this.view.dispatch({
      effects: [
        this.theme.reconfigure(editorThemeExtension(this.mode)),
        this.wrap.reconfigure(this.wordWrap ? EditorView.lineWrapping : []),
        this.readOnlyCompartment.reconfigure(EditorState.readOnly.of(this.readOnly)),
        ...(stored.scroll ? [stored.scroll] : [])
      ]
    });
    this.options.onCursorChange(cursorInfo(this.view.state));
  }

  hasDocument(docId: string): boolean {
    return this.docs.has(docId);
  }

  replaceContent(docId: string, text: string, options?: { markClean?: boolean }): void {
    const state = this.stateOf(docId);
    const stored = this.docs.get(docId);
    if (!state || !stored) return;
    // A clean reload sets the baseline first so the change never reads as an edit.
    if (options?.markClean) stored.baseline = state.toText(text);
    const change = minimalReplacement(state.sliceDoc(), text);
    if (change) {
      if (docId === this.activeId) this.view.dispatch({ changes: change });
      else stored.state = state.update({ changes: change }).state;
    }
    if (options?.markClean) this.options.onDocChange(docId, false);
  }

  markClean(docId: string, cleanText?: string): void {
    const state = this.stateOf(docId);
    const stored = this.docs.get(docId);
    if (!state || !stored) return;
    stored.baseline = cleanText === undefined ? state.doc : state.toText(cleanText);
    this.options.onDocChange(docId, !state.doc.eq(stored.baseline));
  }

  isDirty(docId: string): boolean {
    const state = this.stateOf(docId);
    const stored = this.docs.get(docId);
    return Boolean(state && stored && !state.doc.eq(stored.baseline));
  }

  getContent(docId?: string): string {
    const state = this.stateOf(docId ?? this.activeId ?? "") ?? this.view.state;
    return state.sliceDoc();
  }

  renameDocument(from: string, to: string, fileName: string): void {
    const stored = this.docs.get(from);
    if (!stored || from === to) return;
    if (from === this.activeId) stored.state = this.view.state;
    this.docs.delete(from);
    this.docs.set(to, { ...stored, fileName });
    if (this.activeId === from) this.activeId = to;
    this.loadLanguage(to);
  }

  closeDocument(docId: string): void {
    this.docs.delete(docId);
    if (this.activeId === docId) {
      this.activeId = null;
      this.view.setState(
        this.createState({ text: "", fileName: "", eol: "\n", indent: { kind: "spaces", size: 2 } })
      );
    }
  }

  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    this.view.dispatch({
      effects: this.readOnlyCompartment.reconfigure(EditorState.readOnly.of(readOnly))
    });
  }

  setWordWrap(wordWrap: boolean): void {
    this.wordWrap = wordWrap;
    this.view.dispatch({
      effects: this.wrap.reconfigure(wordWrap ? EditorView.lineWrapping : [])
    });
  }

  setMode(mode: ThemeMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.view.dispatch({ effects: this.theme.reconfigure(editorThemeExtension(mode)) });
  }

  runCommand(command: EditorCommand): void {
    this.view.focus();
    // The search panel carries the replace field as well.
    if (command === "find" || command === "findReplace") openSearchPanel(this.view);
    else if (command === "gotoLine") gotoLine(this.view);
    else toggleComment(this.view);
  }

  revealLines(line: number, endLine?: number): void {
    const doc = this.view.state.doc;
    const first = doc.line(Math.min(Math.max(1, Math.floor(line)), doc.lines));
    const last = doc.line(
      Math.min(Math.max(first.number, Math.floor(endLine ?? first.number)), doc.lines)
    );
    // A single line puts the cursor at its start; a range selects it whole.
    const head = last.number === first.number ? first.from : last.to;
    this.view.dispatch({
      selection: { anchor: first.from, head },
      effects: EditorView.scrollIntoView(first.from, { y: "center" })
    });
  }

  focus(): void {
    this.view.focus();
  }

  destroy(): void {
    this.docs.clear();
    this.view.destroy();
  }
}

export function createCodeMirrorHandle(
  container: HTMLElement,
  options: EditorCreateOptions
): EditorHandle {
  return new CodeMirrorHandle(container, options);
}
