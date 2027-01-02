// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import "../../test/range-layout-stub.js";
import { codeMirrorEngine, type EditorCreateOptions } from "./editor-adapter.js";
import { minimalReplacement } from "./editor-codemirror.js";

function mount(overrides: Partial<EditorCreateOptions> = {}) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const options = {
    mode: "light" as const,
    readOnly: false,
    wordWrap: false,
    onDocChange: vi.fn(),
    onCursorChange: vi.fn(),
    onSave: vi.fn(),
    ...overrides
  };
  const handle = codeMirrorEngine.create(el, options);
  return { el, handle, options };
}

const init =
  (text: string, fileName = "a.ts") =>
  () => ({
    text,
    fileName,
    eol: "\n" as const,
    indent: { kind: "spaces" as const, size: 2 }
  });

function typeAt(el: HTMLElement, from: number, insert: string): void {
  // Drive a user edit through the live view (as typing would).
  const view = EditorView.findFromDOM(el);
  view?.dispatch({ changes: { from, insert }, userEvent: "input.type" });
}

describe("codeMirrorEngine", () => {
  it("mounts the full editor chrome and swaps documents by id", () => {
    const { el, handle } = mount();
    handle.showDocument("a.ts", init("const a = 1;\n"));
    expect(el.querySelector(".cm-editor")).not.toBeNull();
    expect(el.querySelector(".cm-lineNumbers")).not.toBeNull();
    expect(el.querySelector(".cm-foldGutter")).not.toBeNull();
    expect(handle.getContent()).toBe("const a = 1;\n");
    handle.showDocument("b.md", init("# B\n", "b.md"));
    expect(handle.getContent()).toBe("# B\n");
    expect(handle.getContent("a.ts")).toBe("const a = 1;\n");
    expect(handle.hasDocument("a.ts")).toBe(true);
    handle.destroy();
    expect(el.querySelector(".cm-editor")).toBeNull();
    el.remove();
  });

  it("hands the selected lines to the chat on Mod-L, and none for a bare caret", () => {
    const onToChat = vi.fn();
    const { el, handle } = mount({ onToChat });
    handle.showDocument("a.ts", init("one\ntwo\nthree\n"));
    const press = () =>
      el
        .querySelector(".cm-content")!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "l", code: "KeyL", ctrlKey: true, bubbles: true })
        );
    press();
    expect(onToChat).toHaveBeenLastCalledWith(null);
    EditorView.findFromDOM(el)?.dispatch({ selection: { anchor: 4, head: 13 } });
    press();
    expect(onToChat).toHaveBeenLastCalledWith({ first: 2, last: 3 });
    handle.destroy();
    el.remove();
  });

  it("tracks dirtiness against the clean baseline per document", () => {
    const { el, handle, options } = mount();
    handle.showDocument("a.ts", init("x"));
    handle.replaceContent("a.ts", "xy");
    expect(handle.isDirty("a.ts")).toBe(true);
    expect(options.onDocChange).toHaveBeenLastCalledWith("a.ts", true);
    handle.replaceContent("a.ts", "x");
    expect(handle.isDirty("a.ts")).toBe(false);
    handle.replaceContent("a.ts", "xyz");
    handle.markClean("a.ts");
    expect(handle.isDirty("a.ts")).toBe(false);
    expect(options.onDocChange).toHaveBeenLastCalledWith("a.ts", false);
    // Hidden documents update without stealing the view.
    handle.showDocument("b.ts", init("b"));
    handle.replaceContent("a.ts", "changed", { markClean: true });
    expect(handle.getContent()).toBe("b");
    expect(handle.getContent("a.ts")).toBe("changed");
    expect(handle.isDirty("a.ts")).toBe(false);
    handle.destroy();
    el.remove();
  });

  it("keeps undo history across tab switches", () => {
    const { el, handle } = mount();
    handle.showDocument("a.ts", init("abc"));
    typeAt(el, 3, "d");
    expect(handle.getContent()).toBe("abcd");
    handle.showDocument("b.ts", init("other"));
    handle.showDocument("a.ts", init("unused"));
    expect(handle.getContent()).toBe("abcd");
    const content = el.querySelector(".cm-content") as HTMLElement;
    content.focus();
    content.dispatchEvent(
      new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true, bubbles: true })
    );
    expect(handle.getContent()).toBe("abc");
    handle.destroy();
    el.remove();
  });

  it("follows renames, closes documents and keeps CRLF line endings", () => {
    const { el, handle } = mount();
    handle.showDocument("a.ts", () => ({
      text: "one\r\ntwo\r\n",
      fileName: "a.ts",
      eol: "\r\n",
      indent: { kind: "tabs", size: 4 }
    }));
    expect(handle.getContent()).toBe("one\r\ntwo\r\n");
    handle.renameDocument("a.ts", "lib/a.ts", "a.ts");
    expect(handle.hasDocument("a.ts")).toBe(false);
    expect(handle.getContent("lib/a.ts")).toBe("one\r\ntwo\r\n");
    handle.closeDocument("lib/a.ts");
    expect(handle.hasDocument("lib/a.ts")).toBe(false);
    expect(handle.getContent()).toBe("");
    handle.destroy();
    el.remove();
  });

  it("reports cursor info and toggles view preferences without losing text", () => {
    const { el, handle, options } = mount({ readOnly: true });
    handle.showDocument("a.ts", init("line1\nline2"));
    expect(options.onCursorChange).toHaveBeenLastCalledWith({
      line: 1,
      column: 1,
      selectedChars: 0,
      selectedLines: null,
      selectionCount: 1
    });
    handle.setReadOnly(false);
    handle.setWordWrap(true);
    expect(el.querySelector(".cm-lineWrapping")).not.toBeNull();
    handle.setMode("dark");
    handle.focus();
    expect(handle.getContent()).toBe("line1\nline2");
    handle.destroy();
    el.remove();
  });

  it("reveals a line or a clamped line range", () => {
    const { el, handle, options } = mount();
    handle.showDocument("a.ts", init("one\ntwo\nthree\nfour\n"));
    handle.revealLines(3);
    expect(options.onCursorChange).toHaveBeenLastCalledWith({
      line: 3,
      column: 1,
      selectedChars: 0,
      selectedLines: null,
      selectionCount: 1
    });
    handle.revealLines(2, 3);
    expect(options.onCursorChange).toHaveBeenLastCalledWith({
      line: 3,
      column: 6,
      selectedChars: "two\nthree".length,
      selectedLines: { first: 2, last: 3 },
      selectionCount: 1
    });
    // Out-of-range lines clamp to the document (5 lines incl. the empty last).
    handle.revealLines(99);
    expect(options.onCursorChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ line: 5, selectedChars: 0 })
    );
    handle.destroy();
    el.remove();
  });

  it("names languages for the status bar", () => {
    expect(codeMirrorEngine.describeLanguage("src/app.ts")).toBe("TypeScript");
    expect(codeMirrorEngine.describeLanguage("README.md")).toBe("Markdown");
    expect(codeMirrorEngine.describeLanguage("Plan.MD")).toBe("Markdown");
    expect(codeMirrorEngine.describeLanguage("Dockerfile")).toBe("Dockerfile");
    expect(codeMirrorEngine.describeLanguage(".env")).toBe("Properties files");
    expect(codeMirrorEngine.describeLanguage("notes.unknownext")).toBe("Plain text");
  });
});

describe("minimalReplacement", () => {
  it("replaces only the changed middle", () => {
    expect(minimalReplacement("hello world", "hello brave world")).toEqual({
      from: 6,
      to: 6,
      insert: "brave "
    });
    expect(minimalReplacement("abc", "abc")).toBeNull();
    expect(minimalReplacement("aXc", "aYc")).toEqual({ from: 1, to: 2, insert: "Y" });
    expect(minimalReplacement("aaa", "aa")).toEqual({ from: 2, to: 3, insert: "" });
  });
});
