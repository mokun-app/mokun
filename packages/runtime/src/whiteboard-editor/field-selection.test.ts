// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import { mountWhiteboardEditor, type WhiteboardEditorHandle } from "./editor.js";

let editor: WhiteboardEditorHandle | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/**
 * An open note of three words, with `selected` characters of it selected the way WebKit reports
 * it: to a caller that names the shadow root, and no longer once focus is elsewhere.
 */
function openNote(selected: number) {
  const container = document.body.appendChild(document.createElement("div"));
  editor = mountWhiteboardEditor(container, {
    spec: normalizeWhiteboardSpec({
      elements: [{ id: "a", sticky: "quay opens early", x: 0, y: 0, w: 100, h: 100 }]
    }).spec,
    revision: "r1",
    host: {
      kind: "mokun",
      savedLabel: "Saved",
      canSendToChat: false,
      save: async () => ({ ok: true }),
      exportFile: () => ({ ok: true })
    }
  });
  const board = container.shadowRoot!.querySelector(".wb")!;
  board.dispatchEvent(new KeyboardEvent("keydown", { key: "a", metaKey: true }));
  board.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  const field = container.shadowRoot!.querySelector<HTMLElement>(".wb-editor-field.is-rich")!;
  const words = document.createTreeWalker(field, NodeFilter.SHOW_TEXT).nextNode()!;
  const range = document.createRange();
  range.setStart(words, 0);
  range.setEnd(words, selected);
  vi.spyOn(document, "getSelection").mockReturnValue({
    rangeCount: 0,
    getComposedRanges: () =>
      container.shadowRoot!.activeElement instanceof HTMLInputElement ? [] : [range]
  } as unknown as Selection);
  vi.spyOn(window, "getSelection").mockReturnValue({
    collapseToEnd: () => undefined,
    setBaseAndExtent: (_node: Node, start: number, _end: Node, end: number) =>
      commands.push(`select ${start}-${end}`)
  } as unknown as Selection);
  const commands: string[] = [];
  Object.assign(document, { execCommand: (name: string) => commands.push(name) > 0 });
  const press = (key: string) =>
    field.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: true, bubbles: true }));
  return { shadow: container.shadowRoot!, commands, press };
}

describe("the format bar on an open text field", () => {
  it("marks the selected words alone", () => {
    const { commands, press } = openNote(4);
    press("b");
    expect(commands).toEqual(["bold"]);
  });

  it("marks the whole text at a bare caret", () => {
    const { commands, press } = openNote(0);
    press("b");
    expect(commands).toEqual(["selectAll", "bold"]);
  });

  it("links the words that were selected before focus went to the link field", () => {
    const { shadow, commands, press } = openNote(4);
    press("k");
    const link = shadow.querySelector<HTMLInputElement>("[data-keeps-editing] input")!;
    link.value = "https://example.org";
    link.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(commands).toEqual(["select 0-4", "createLink"]);
  });
});
