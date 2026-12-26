import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { handleCreateWhiteboardArtifact } from "../tools/definitions/handlers/whiteboard-tool-handler.js";
import { saveWhiteboardContent } from "../tools/artifact/artifact-whiteboard-save.js";
import { mergeWhiteboardSpec } from "./whiteboard-edit-merge.js";
import { whiteboardFieldCuts } from "./whiteboard-field-cuts.js";
import { applyWhiteboardOps } from "./whiteboard-ops.js";
import { normalizeWhiteboardSpec, WHITEBOARD_LIMITS } from "./whiteboard-spec.js";

const long = (limit: number, over = 10) => "n".repeat(limit + over);

const base = normalizeWhiteboardSpec({
  title: "Orchard",
  frames: [{ id: "f", name: "Rows", elements: [{ id: "a", sticky: "pears" }] }]
}).spec;

describe("field limits are reported", () => {
  it("names the element, the field and both lengths on a new board", () => {
    const { dropped } = normalizeWhiteboardSpec({
      title: long(WHITEBOARD_LIMITS.boardTitleChars),
      frames: [
        {
          name: "Rows",
          notes: long(WHITEBOARD_LIMITS.notesChars),
          elements: [
            { sticky: long(WHITEBOARD_LIMITS.textChars) },
            { kind: "card", title: "Prune", text: long(WHITEBOARD_LIMITS.cardTextChars) },
            {
              kind: "table",
              rows: Array.from({ length: WHITEBOARD_LIMITS.tableRows + 2 }, () => [
                long(WHITEBOARD_LIMITS.cellChars)
              ])
            }
          ]
        }
      ]
    });

    expect(dropped).toEqual(
      expect.arrayContaining([
        expect.stringContaining("board: title cut to 200 of 210 characters"),
        expect.stringContaining("frame 1: notes cut to 4000 of 4010 characters"),
        expect.stringContaining('element 1 on frame "Rows": text cut to 8000 of 8010'),
        expect.stringContaining('element 2 on frame "Rows": card text cut to 2000 of 2010'),
        expect.stringContaining("table cut to 30 of 32 rows"),
        expect.stringContaining("30× table cell cut to 500 of 510 characters")
      ])
    );
  });

  it("says nothing about a board that fits", () => {
    expect(
      normalizeWhiteboardSpec({ frames: [{ name: "n".repeat(120), elements: [{ text: "ok" }] }] })
        .dropped
    ).toEqual([]);
  });

  it("reports cuts from ops on a saved board", () => {
    const { dropped, spec } = applyWhiteboardOps(base, [
      { op: "update", id: "a", text: long(WHITEBOARD_LIMITS.textChars) },
      { op: "update_frame", frame: "Rows", notes: long(WHITEBOARD_LIMITS.notesChars) },
      { op: "add", frame: "Rows", text: "plums" },
      { op: "connect", from: "a", to: "plums", label: long(WHITEBOARD_LIMITS.connectorLabelChars) },
      { op: "comment", on: "a", text: long(WHITEBOARD_LIMITS.commentChars) },
      { op: "update_board", title: long(WHITEBOARD_LIMITS.boardTitleChars) },
      { op: "add", frame: "Rows", mindmap: "Crop", children: [long(400)] }
    ]);

    expect(spec.frames[0]!.notes).toHaveLength(WHITEBOARD_LIMITS.notesChars);
    expect(dropped.filter((note) => note.includes(" cut to "))).toEqual([
      expect.stringContaining('element "a": text cut to 8000 of 8010'),
      expect.stringContaining('frame "Rows": notes cut to 4000 of 4010'),
      expect.stringContaining("connector a → plums: label cut to 120 of 130"),
      expect.stringContaining("comment: comment cut to 2000 of 2010"),
      expect.stringContaining("op 6: board: title cut to 200 of 210"),
      expect.stringContaining("op 7: mind-map node text cut to 400 of 410")
    ]);
  });

  it("names each cut of a merged spec once", () => {
    const { dropped } = mergeWhiteboardSpec(base, {
      connectors: [{ from: "a", to: { x: 5, y: 5 }, label: long(120) }]
    });

    expect(dropped.filter((note) => note.includes(" cut to "))).toHaveLength(1);
  });

  it("reaches the model in the tool result", async () => {
    const root = makeTempDirSync("board-cuts-");
    const result = JSON.parse(
      await handleCreateWhiteboardArtifact(
        root,
        {
          title: "Orchard",
          whiteboard: { frames: [{ name: "Rows", elements: [{ sticky: long(8_000) }] }] }
        },
        {}
      )
    ) as { dropped: string[]; message: string };

    expect(result.dropped).toEqual([expect.stringContaining("text cut to 8000 of 8010")]);
    expect(result.message).toContain("`dropped`");
  });

  it("is returned by the save for the spec it was given, as data", async () => {
    const root = makeTempDirSync("board-save-cuts-");
    const rel = "artifacts/orchard/orchard.html";
    const abs = path.join(root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    const spec = {
      title: "Orchard",
      elements: [{ id: "a", kind: "sticky", content: { text: long(8_000) } }]
    };

    const { cuts } = await saveWhiteboardContent(root, abs, rel, spec, { mode: "created" });

    expect(cuts).toEqual([
      { id: "a", field: "text", kept: 8_000, given: 8_010, unit: "characters" }
    ]);
    expect(whiteboardFieldCuts(base)).toEqual([]);
  });
});
