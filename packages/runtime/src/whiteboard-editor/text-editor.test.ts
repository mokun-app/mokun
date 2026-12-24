// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import { setCell } from "./commands-blocks.js";
import { locate } from "./commands.js";
import type { BoardView } from "./board-view.js";
import type { EditorContext } from "./context.js";
import { EditorStore, initialState } from "./state.js";
import { TextEditor } from "./text-editor.js";

function setup() {
  const spec = normalizeWhiteboardSpec({
    elements: [{ id: "t", kind: "table", x: 0, y: 0, rows: [["before", ""]] }]
  }).spec;
  const store = new EditorStore(initialState(spec, {}));
  const host = document.body.appendChild(document.createElement("div"));
  const shadow = host.attachShadow({ mode: "open" });
  const root = shadow.appendChild(document.createElement("div"));
  const context = {
    store,
    layers: { shadow, root, chrome: root },
    screenRect: (rect: unknown) => rect,
    toScreen: (point: unknown) => point
  } as unknown as EditorContext;
  const board = { setHidden: () => undefined } as unknown as BoardView;
  const editor = new TextEditor(context, board, { mindKey: () => {}, linkKey: () => {} });
  const cell = () => {
    const element = locate(store.state.spec, "t")!.element;
    return element.kind === "table" ? element.rows[0]![0] : undefined;
  };
  return { store, editor, cell };
}

describe("closing a table cell", () => {
  it("keeps a change that arrived while the untouched field was open", () => {
    const { store, editor, cell } = setup();
    editor.open("t", { cell: { row: 0, col: 0 } });
    store.replaceSpec(setCell(store.state.spec, "t", 0, 0, "from the model"));
    editor.commit();
    expect(cell()).toBe("from the model");
  });
});
