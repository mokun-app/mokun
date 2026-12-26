import { describe, expect, it } from "vitest";

import {
  buildWhiteboardDocument,
  readWhiteboardDocument
} from "../whiteboard/whiteboard-document.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { deleteItems, locate } from "./commands.js";
import { insertItem } from "./commands-insert.js";
import { fileBoardKey, reconcileLocalCopy } from "./host-standalone.js";

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Standalone",
    elements: [
      { id: "a", sticky: "A", x: 0, y: 0, w: 100, h: 100 },
      { id: "b", sticky: "B", x: 300, y: 0, w: 100, h: 100 }
    ]
  }).spec;
}

describe("standalone file vs this browser's copy", () => {
  it("merges browser-only edits with a file Mokun rewrote later", () => {
    const opened = board();
    const browser = insertItem(opened, { kind: "sticky", at: { x: 0, y: 400 }, text: "browser" });
    const mokun = insertItem(deleteItems(opened, ["b"]), {
      kind: "sticky",
      at: { x: 600, y: 400 },
      text: "mokun"
    });
    const merged = reconcileLocalCopy(mokun.spec, { spec: browser.spec, base: opened });
    expect(locate(merged, browser.id)).toBeDefined();
    expect(locate(merged, mokun.id)).toBeDefined();
    expect(locate(merged, "b")).toBeUndefined();
  });

  it("takes the file as-is without browser edits, and keeps both sides of a copy with no base", () => {
    const opened = board();
    const mokun = deleteItems(opened, ["a"]);
    expect(locate(reconcileLocalCopy(mokun, { spec: opened, base: opened }), "a")).toBeUndefined();
    const browser = insertItem(opened, { kind: "sticky", at: { x: 0, y: 400 }, text: "browser" });
    const legacy = reconcileLocalCopy(mokun, { spec: browser.spec });
    expect(locate(legacy, browser.id)).toBeDefined();
    expect(locate(legacy, "b")).toBeDefined();
    expect(reconcileLocalCopy(mokun, undefined)).toBe(mokun);
  });

  it("derives distinct keys for files without a board id; the reader invents neither id nor time", () => {
    expect(fileBoardKey("/Users/me/a.html")).not.toBe(fileBoardKey("/Users/me/b.html"));
    expect(fileBoardKey("/Users/me/a.html")).toBe(fileBoardKey("/Users/me/a.html"));
    const html = buildWhiteboardDocument(board(), { boardId: "x" }).replace(
      /"boardId":"x","savedAt":"[^"]+",/,
      ""
    );
    const data = readWhiteboardDocument(html)!;
    expect(data.spec.title).toBe("Standalone");
    expect(data.boardId).toBeUndefined();
    expect(data.savedAt).toBeUndefined();
  });
});
