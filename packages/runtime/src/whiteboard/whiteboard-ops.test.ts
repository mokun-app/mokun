import { readFile, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { formatToolResult } from "../agent/presentation/formatters/tool-results.js";
import { handleCanvasAction } from "../ipc/processors/canvas-processor.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { executeBuiltinTool } from "../tools/definitions/handlers/builtin-tool-executor.js";
import { loadWhiteboardSpec } from "../tools/artifact/artifact-whiteboard-read.js";
import { buildWhiteboardDocument } from "./whiteboard-document.js";
import { hasActionableArtifactQualityFindings } from "../tools/artifact/artifact-html-quality.js";
import { mergeWhiteboardSpec } from "./whiteboard-edit-merge.js";
import { outlineWhiteboard, whiteboardHints } from "./whiteboard-lint.js";
import { applyWhiteboardOps, coerceWhiteboardOps } from "./whiteboard-ops.js";
import { normalizeWhiteboardSpec, type WhiteboardSpec } from "./whiteboard-spec.js";
import { webFetchPageFromContent } from "../tools/web/web-fetch-result.js";

async function call(
  workspaceRoot: string,
  args: Record<string, unknown>,
  name = "create_whiteboard_artifact"
) {
  return JSON.parse(
    await executeBuiltinTool(
      {
        workspaceRoot,
        webSearch: {
          search: async () => "",
          fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
        }
      },
      { id: `call_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }
    )
  ) as Record<string, unknown> & { board: string; changes: Record<string, number> };
}

function board(): WhiteboardSpec {
  return normalizeWhiteboardSpec({
    title: "Retro",
    frames: [
      {
        id: "good",
        name: "Went well",
        x: 40,
        y: 40,
        w: 400,
        h: 300,
        elements: [{ id: "t1", text: "Fast CI" }]
      },
      { id: "bad", name: "Improve", x: 480, y: 40, w: 400, h: 300, elements: [] }
    ]
  }).spec;
}

describe("flat shorthand + flow layout", () => {
  it("accepts text/bullets/shape shorthand and stacks elements without coordinates", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          name: "Ideas",
          elements: [
            { text: "Big idea", size: 32, bold: true },
            { bullets: ["one", "two", "three"] },
            { shape: "roundRect", color: "#fef3bd" }
          ]
        }
      ]
    });
    const [heading, list, sticky] = spec.frames[0]!.elements;
    expect(heading).toMatchObject({ kind: "text", fontSize: 32 });
    expect(
      heading!.kind === "text" &&
        typeof heading!.content !== "string" &&
        heading!.content.marks?.[0]?.mark
    ).toBe("bold");
    expect(list!.kind === "text" && typeof list!.content !== "string" && list!.content.list).toBe(
      "bullet"
    );
    expect(sticky).toMatchObject({ kind: "shape", shape: "roundRect", fill: "#fef3bd" });
    // Flowed: each element starts below the previous one — no overlap.
    const boxes = spec.frames[0]!.elements.map((element) =>
      element.kind === "stroke" ? null : element.box
    )!;
    expect(boxes[1]!.y).toBeGreaterThanOrEqual(boxes[0]!.y + boxes[0]!.height);
    expect(boxes[2]!.y).toBeGreaterThanOrEqual(boxes[1]!.y + boxes[1]!.height);
    // The frame grew to hold them.
    expect(spec.frames[0]!.box.height).toBeGreaterThanOrEqual(boxes[2]!.y + boxes[2]!.height);
  });

  it("reads x/y/w/h on frames and elements", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          name: "A",
          x: 10,
          y: 20,
          w: 300,
          h: 200,
          elements: [{ text: "hi", x: 5, y: 6, w: 100, h: 30 }]
        }
      ]
    });
    expect(spec.frames[0]!.box).toEqual({ x: 10, y: 20, width: 300, height: 200 });
    const element = spec.frames[0]!.elements[0]!;
    expect(element.kind !== "stroke" && element.box).toEqual({
      x: 5,
      y: 6,
      width: 100,
      height: 30
    });
  });
});

describe("ops on a live board", () => {
  it("adds, updates, moves, and removes by id without touching anything else", () => {
    const { spec, changes, errors } = applyWhiteboardOps(board(), [
      { op: "add", frame: "Improve", text: "Flaky e2e tests" },
      { op: "update", id: "t1", text: "Fast CI (8 min)", color: "#43a047" },
      { op: "move", id: "t1", x: 60, y: 120 },
      { op: "add", frame: "Risks", text: "Budget" },
      { op: "remove_frame", frame: "Went well" },
      { op: "nope" }
    ]);
    expect(errors).toEqual([expect.stringContaining("unknown op")]);
    expect(changes).toMatchObject({ elementsAdded: 2, framesAdded: 1, framesRemoved: 1 });
    expect(spec.frames.map((frame) => frame.name)).toEqual(["Improve", "Risks"]);
    expect(spec.frames[0]!.elements[0]).toMatchObject({ kind: "text", content: "Flaky e2e tests" });
  });

  it("an update keeps the fields it does not name", () => {
    const { spec } = applyWhiteboardOps(board(), [{ op: "move", id: "t1", x: 200 }]);
    const element = spec.frames[0]!.elements[0]!;
    expect(element).toMatchObject({ kind: "text", content: "Fast CI" });
    expect(element.kind !== "stroke" && element.box.x).toBe(200);
    expect(element.kind !== "stroke" && element.box.y).toBe(24);
  });

  it("accepts JSON-stringified ops and a single op object", () => {
    expect(coerceWhiteboardOps('[{"op":"remove","id":"t1"}]')).toHaveLength(1);
    expect(coerceWhiteboardOps({ op: "remove", id: "t1" })).toHaveLength(1);
  });
});

describe("merge never deletes by omission", () => {
  it("keeps the user's elements when the model re-sends a frame without them", () => {
    const withUserWork = applyWhiteboardOps(board(), [
      { op: "add", frame: "good", id: "user1", text: "User sticky" }
    ]).spec;
    const { spec, changes } = mergeWhiteboardSpec(withUserWork, {
      frames: [
        {
          id: "good",
          elements: [{ text: "Fast CI", color: "#e0501a" }, { text: "New from model" }]
        }
      ]
    });
    const texts = spec.frames[0]!.elements.map(
      (element) => element.kind === "text" && element.content
    );
    expect(texts).toEqual(["Fast CI", "User sticky", "New from model"]);
    // Id-less re-send of "Fast CI" updated the existing element — no duplicate.
    expect(changes).toMatchObject({ elementsUpdated: 1, elementsAdded: 1, elementsRemoved: 0 });
    expect(spec.frames.map((frame) => frame.id)).toEqual(["good", "bad"]);
  });

  it("removes only what carries remove: true", () => {
    const { spec } = mergeWhiteboardSpec(board(), {
      frames: [{ id: "good", elements: [{ id: "t1", remove: true }] }]
    });
    expect(spec.frames[0]!.elements).toHaveLength(0);
  });
});

describe("hints and outline", () => {
  it("flags text that outgrows its box as an optional hint", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          name: "A",
          x: 0,
          y: 0,
          w: 400,
          h: 300,
          elements: [{ id: "long", text: "word ".repeat(200), x: 10, y: 10, w: 120, h: 30 }]
        }
      ]
    });
    expect(whiteboardHints(spec)[0]).toContain("long");
    const outline = outlineWhiteboard(spec);
    expect(outline).toContain("frame");
    expect(outline).toContain("long text");
  });

  it("prints a text's ink when it is not the default, so green letters never read as a green note", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          name: "A",
          elements: [
            { id: "g", text: "Green", color: "green" },
            { id: "p", text: "Plain" },
            { id: "n", sticky: "Note", color: "green" }
          ]
        }
      ]
    });
    const lines = outlineWhiteboard(spec).split("\n");
    expect(lines.find((line) => line.startsWith("  g "))).toMatch(
      / text "Green" .* size 16 ink #2e9d57$/
    );
    expect(lines.find((line) => line.startsWith("  p "))).toMatch(/ size 16$/);
    expect(lines.find((line) => line.startsWith("  n "))).toMatch(/ sticky "Note" .* #d3f9d8$/);
  });
});

describe("create_whiteboard_artifact round trip", () => {
  it("creates from shorthand, edits with ops, and never reports HTML QA findings", async () => {
    const workspaceRoot = await makeTempDir("mokun-whiteboard-ops-");
    const created = await call(workspaceRoot, {
      path: "artifacts/retro/index.html",
      whiteboard: {
        title: "Retro",
        frames: [{ name: "Went well", elements: [{ text: "Fast CI" }] }, { name: "Improve" }]
      }
    });
    expect(created.success).toBe(true);
    expect(created.message).not.toContain("static QA");
    expect(hasActionableArtifactQualityFindings(created.quality as never)).toBe(false);
    expect(created).not.toHaveProperty("spec");
    expect(created.board).toContain('"Went well"');

    const edited = await call(workspaceRoot, {
      path: "artifacts/retro/index.html",
      ops: [
        { op: "add", frame: "Improve", text: "Flaky tests" },
        { op: "update_board", color: "#eef2f7" }
      ]
    });
    expect(edited.mode).toBe("updated");
    expect(edited.changes.elementsAdded).toBe(1);
    expect(edited.board).toContain("Flaky tests");
    expect(edited.board).toContain("Fast CI");

    const read = await call(workspaceRoot, { path: "artifacts/retro/index.html" }, "read_artifact");
    expect(read.contentMode).toBe("whiteboard-outline");
    expect(read.content).toContain("Flaky tests");
    const validated = await call(
      workspaceRoot,
      { path: "artifacts/retro/index.html" },
      "validate_artifact"
    );
    expect(validated.needsFixes).toBe(false);

    const empty = await call(workspaceRoot, { path: "artifacts/retro/index.html" });
    expect(empty.success).toBe(false);

    // The chat line is a change summary, not an "Artifact QA" verdict.
    const line = formatToolResult({
      toolName: "create_whiteboard_artifact",
      rawOutput: JSON.stringify(edited)
    });
    expect(line).toContain("Board updated · 1 added");
    expect(line).not.toContain("Artifact QA");
  });
});

describe("canvas save", () => {
  it("replaces the board from the canvas but refuses a stale base revision", async () => {
    const workspaceRoot = await makeTempDir("mokun-whiteboard-canvas-");
    const created = await call(workspaceRoot, {
      path: "artifacts/b/b.html",
      whiteboard: {
        frames: [
          { id: "a", name: "A" },
          { id: "b", name: "B" }
        ]
      }
    });
    const context = { deps: { workspaceRoot } as unknown as IpcServerDeps };
    const save = async (spec: unknown, baseRevision?: string) =>
      (await handleCanvasAction(context, "saveWhiteboard", {
        path: "artifacts/b/b.html",
        spec,
        baseRevision
      })) as {
        result: Record<string, unknown>;
      };

    // The user deleted frame "b" on the canvas: a full-document save keeps it deleted.
    const first = await save(
      { title: "Board", frames: [{ id: "a", name: "A" }] },
      created.revision as string
    );
    expect(first.result.success).toBe(true);
    const specPath = path.join(workspaceRoot, "artifacts/b/.mokun/specs/b.html.whiteboard.json");
    expect(
      JSON.parse(await readFile(specPath, "utf8")).frames.map((frame: { id: string }) => frame.id)
    ).toEqual(["a"]);

    // The agent writes meanwhile; a save from the old revision is a conflict.
    await call(workspaceRoot, {
      path: "artifacts/b/b.html",
      ops: [{ op: "add", frame: "a", text: "agent" }]
    });
    const stale = await save(
      { title: "Board", frames: [{ id: "a", name: "A" }] },
      first.result.revision as string
    );
    expect(stale.result).toMatchObject({ success: false, conflict: true });
    expect(JSON.stringify(stale.result.spec)).toContain("agent");
  });
});

describe("tool save vs canvas save race", () => {
  it("never overwrites a canvas save that lands while the tool is editing", async () => {
    for (let round = 0; round < 4; round += 1) {
      const workspaceRoot = await makeTempDir("mokun-whiteboard-race-");
      const created = await call(workspaceRoot, {
        path: "artifacts/r/r.html",
        whiteboard: { frames: [{ id: "a", name: "A" }] }
      });
      const context = { deps: { workspaceRoot } as unknown as IpcServerDeps };
      const [tool, canvas] = await Promise.all([
        call(workspaceRoot, {
          path: "artifacts/r/r.html",
          ops: [{ op: "add", frame: "a", text: "agent" }]
        }),
        handleCanvasAction(context, "saveWhiteboard", {
          path: "artifacts/r/r.html",
          spec: {
            title: "Board",
            frames: [
              { id: "a", name: "A" },
              { id: "u", name: "User" }
            ]
          },
          baseRevision: created.revision
        }) as Promise<{ result: Record<string, unknown> }>
      ]);
      expect(tool.success).toBe(true);
      const final = await loadWhiteboardSpec(path.join(workspaceRoot, "artifacts/r/r.html"));
      expect(JSON.stringify(final!.spec)).toContain("agent");
      // A canvas save that reported success is on disk; otherwise it came back as a conflict to merge.
      if (canvas.result.success) expect(final!.spec.frames.map((frame) => frame.id)).toContain("u");
      else expect(canvas.result.conflict).toBe(true);
    }
  });
});

describe("partial create", () => {
  it("reports a connector the new board could not attach", async () => {
    const workspaceRoot = await makeTempDir("mokun-whiteboard-partial-");
    const result = await call(workspaceRoot, {
      path: "artifacts/p/p.html",
      whiteboard: {
        frames: [
          { id: "a", name: "Ideas" },
          { id: "b", name: "Risks" }
        ],
        connectors: [
          { from: "Ideas", to: "Risks" },
          { from: "Ideas", to: "Ghost" }
        ]
      }
    });
    expect(result.status).toBe("partial");
    expect(JSON.stringify(result.errors)).toContain("Ghost");
    const saved = await loadWhiteboardSpec(path.join(workspaceRoot, "artifacts/p/p.html"));
    expect(saved!.spec.connectors?.map((item) => `${item.from}→${item.to}`)).toEqual(["a→b"]);
  });
});

describe("board file edited outside Mokun", () => {
  it("adopts the newer board embedded in the HTML file", async () => {
    const workspaceRoot = await makeTempDir("mokun-whiteboard-external-");
    await call(workspaceRoot, {
      path: "artifacts/ext/ext.html",
      whiteboard: { frames: [{ id: "f", name: "F", elements: [{ id: "a", sticky: "One" }] }] }
    });
    const abs = path.join(workspaceRoot, "artifacts/ext/ext.html");
    const before = await loadWhiteboardSpec(abs);
    // Someone kept working in a browser and autosaved into the file.
    const edited = applyWhiteboardOps(before!.spec, [
      { op: "add", frame: "F", sticky: "Two" }
    ]).spec;
    await writeFile(abs, buildWhiteboardDocument(edited, { boardId: "b" }));
    const later = new Date(Date.now() + 10_000);
    await utimes(abs, later, later);
    const after = await loadWhiteboardSpec(abs);
    expect(
      after!.spec.frames[0]!.elements.map((element) => element.kind === "sticky" && element.content)
    ).toEqual(["One", "Two"]);
    expect(after!.revision).not.toBe(before!.revision);
    // Adopted into the sidecar: the next load is stable.
    expect((await loadWhiteboardSpec(abs))!.revision).toBe(after!.revision);
  });
});

describe("what a local model actually sent (Copilot board session)", () => {
  it("names a frame from add_frame's frame ref and never adds a twin", () => {
    const base = normalizeWhiteboardSpec({ title: "Copilot" }).spec;
    const { spec, errors } = applyWhiteboardOps(base, [
      { op: "add_frame", frame: "overview" },
      { op: "add_frame", frame: "features" },
      { op: "add", frame: "overview", text: "hello" },
      { op: "add_frame", frame: "overview" }
    ]);
    expect(errors).toEqual([]);
    expect(spec.frames.map((frame) => frame.name)).toEqual(["overview", "features"]);
  });

  it("reads a sticky nested under its kind, or sent as a flag", () => {
    const base = normalizeWhiteboardSpec({}).spec;
    const { spec, errors } = applyWhiteboardOps(base, [
      {
        op: "add",
        frame: "Ideas",
        sticky: { color: "#FFE082", text: "Nested", x: 60, y: 50, w: 220, h: 130 }
      },
      { op: "add", frame: "Ideas", sticky: true, text: "Flag", color: "pink" },
      { op: "add", frame: "Ideas", element: { sticky: "Wrapped" } }
    ]);
    expect(errors).toEqual([]);
    const elements = spec.frames[0]!.elements;
    expect(elements.map((element) => element.kind)).toEqual(["sticky", "sticky", "sticky"]);
    expect(elements[0]).toMatchObject({
      content: "Nested",
      color: "#ffe082",
      box: { x: 60, y: 50, width: 220, height: 130 }
    });
    expect(elements[1]).toMatchObject({ content: "Flag" });
  });

  it("flows frames added without a position into rows once they have grown, never overlapping", () => {
    const base = normalizeWhiteboardSpec({}).spec;
    const ops: unknown[] = ["a", "b", "c", "d"].map((name) => ({ op: "add_frame", name }));
    // Content added after the frames makes some of them grow past their default size.
    for (let index = 0; index < 8; index += 1)
      ops.push({ op: "add", frame: "a", text: `line ${index}` });
    ops.push({ op: "add", frame: "b", sticky: "wide", x: 640, y: 40, w: 300, h: 120 });
    const { spec } = applyWhiteboardOps(base, ops);
    const boxes = spec.frames.map((frame) => frame.box);
    expect(boxes[1]!.width).toBeGreaterThan(720);
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }
    }
    expect(boxes[1]!.y).toBe(boxes[0]!.y);
  });
});

describe("feedback the model can act on", () => {
  it("says what arrived and the form that works, instead of a bare 'unknown kind'", () => {
    const base = normalizeWhiteboardSpec({}).spec;
    const { errors } = applyWhiteboardOps(base, [
      { op: "add", frame: "Ideas", kind: "note2", text: "x" },
      { op: "add", frame: "Ideas", title: "Offline mode" },
      { op: "add", frame: "Ideas", sticky: 42 },
      { op: "add", frame: "Ideas", color: "pink" }
    ]);
    expect(errors[0]).toMatch(
      /kind "note2" is not a whiteboard kind — use one of \{sticky: "Idea"/
    );
    expect(errors[1]).toMatch(
      /got \{title\}: put the words in `text` \(or `sticky` for a note\), e.g. \{sticky: "Offline mode"\}/
    );
    expect(errors[2]).toMatch(/`sticky` must hold the words as a string/);
    expect(errors[3]).toMatch(/^element 4 on frame "Ideas": got \{color\}: no content to show/);
  });

  it("reads label-ish keys as the words", () => {
    const { spec } = normalizeWhiteboardSpec({
      frames: [{ name: "F", elements: [{ label: "From label" }, { body: "From body" }] }]
    });
    expect(
      spec.frames[0]!.elements.map((element) => element.kind === "text" && element.content)
    ).toEqual(["From label", "From body"]);
  });

  it("shrinks a model's note text to fit its paper, and hints carry the fixing op", () => {
    const long =
      "Zielgruppe:\n• Enterprise-Kunden\n• Einzelanwender\n• Entwickler\n• Bildungseinrichtungen";
    const { spec } = normalizeWhiteboardSpec({
      frames: [
        {
          name: "Overview",
          x: 40,
          y: 40,
          w: 400,
          h: 300,
          elements: [
            { id: "fits", sticky: long, x: 20, y: 20, w: 220, h: 140 },
            { id: "sized", sticky: long, size: 18, x: 20, y: 180, w: 220, h: 100 },
            { id: "out", sticky: "Wide", x: 300, y: 20, w: 200, h: 100 }
          ]
        }
      ]
    });
    const fits = spec.frames[0]!.elements[0]!;
    expect(fits.kind === "sticky" && fits.fontSize).toBeLessThan(18);
    const hints = whiteboardHints(spec);
    expect(
      hints.some((hint) =>
        /^sized in "Overview": text needs ~\d+px, box is 100px → \{op:"update", id:"sized", h:\d+\}/.test(
          hint
        )
      )
    ).toBe(true);
    expect(hints).toContain(
      'out in "Overview" stick out of the frame → {op:"update_frame", frame:"Overview", w:524, h:300}'
    );
    expect(hints.some((hint) => hint.startsWith("fits "))).toBe(false);
  });

  it("marks a partial save, groups the same mistake, and reports lost items of a new board as errors", async () => {
    const workspaceRoot = await makeTempDir("wb-feedback-");
    const created = await call(workspaceRoot, {
      whiteboard: {
        title: "Lost",
        frames: [
          {
            name: "A",
            elements: [{ sticky: "ok" }, { color: "pink" }, { color: "blue" }, { color: "green" }]
          }
        ]
      }
    });
    expect(created.status).toBe("partial");
    expect(created.errors).toEqual([
      expect.stringMatching(/^3× elements 2, 3, 4 on frame "A": got \{color\}: no content/)
    ]);
    expect(String(created.message)).toMatch(/^3 item\(s\) you sent are NOT on the board/);
    const clean = await call(workspaceRoot, {
      path: String(created.path),
      ops: [{ op: "add", frame: "A", sticky: "more" }]
    });
    expect(clean.status).toBeUndefined();
    expect(clean.errors).toBeUndefined();
  });

  it("groups reading notes, points the message at them, and measures delivery on the saved board", async () => {
    const workspaceRoot = await makeTempDir("wb-reading-");
    const args = {
      whiteboard: {
        title: "Retro",
        frames: [
          { name: "Lief gut", elements: [{ sticky: "Fast CI" }] },
          {
            name: "Aktionen",
            elements: [
              { text: "A", color: "green" },
              { text: "B", color: "green" },
              { text: "C", color: "green" }
            ]
          },
          "not a frame"
        ]
      }
    };
    const created = await call(workspaceRoot, args);
    expect(created.status).toBeUndefined();
    expect(created.dropped).toEqual([
      expect.stringMatching(
        /^3× elements 1, 2, 3 on frame "Aktionen": no kind named, so this is plain text/
      ),
      "frame 3: not an object"
    ]);
    expect(String(created.message)).toContain("read `dropped` (2 notes)");
    expect(created._fidelity).toEqual({
      requested: { frames: 3, ops: 0 },
      delivered: { frames: 2, ops: 0, elements: 4, sticky: 1, text: 3 }
    });
    // The airlock now sees the lost frame instead of a delivered count copied from the request.
    const { measureToolFidelity } = await import("../agent/airlock/fidelity-registry.js");
    expect(measureToolFidelity("create_whiteboard_artifact", args, created, [])?.dropped).toEqual([
      expect.objectContaining({ what: "1 frames" })
    ]);
    const removed = await call(workspaceRoot, {
      path: String(created.path),
      whiteboard: { frames: [{ name: "Lief gut", remove: true }] }
    });
    expect(removed._fidelity).toMatchObject({
      requested: { frames: 1 },
      delivered: { frames: 1, elements: 3 }
    });
    expect(removed.dropped).toBeUndefined();
    expect(String(removed.message)).not.toContain("dropped");
  });

  it("counts a frame the board holds under a made-up or capped name as delivered", async () => {
    const workspaceRoot = await makeTempDir("wb-frames-");
    const created = await call(workspaceRoot, {
      whiteboard: { frames: [{ name: "  " }, { name: `${"Lang ".repeat(40)}` }, { id: " f1 " }] }
    });
    expect(created._fidelity).toMatchObject({ requested: { frames: 3 }, delivered: { frames: 3 } });
  });
});

/** A kind the edit names is honored — never a success that changed nothing (eval wb-create-retro). */
describe("changing an element's kind", () => {
  function plainText(): WhiteboardSpec {
    return normalizeWhiteboardSpec({
      frames: [
        {
          name: "Aktionen",
          elements: [
            { id: "a1", text: "Pipeline planen", color: "green", rotation: 3, x: 30, y: 40 }
          ]
        }
      ]
    }).spec;
  }

  it.each([
    ["kind", { kind: "sticky" }],
    ["a kind flag", { sticky: true }],
    ["the kind key", { type: "note" }]
  ])(
    "turns text into a note by %s, keeping id, place, words, and color in its paper role",
    (_label, fields) => {
      const edit = applyWhiteboardOps(plainText(), [{ op: "update", id: "a1", ...fields }]);
      expect(edit.errors).toEqual([]);
      expect(edit.dropped).toEqual([]);
      expect(edit.changes.elementsUpdated).toBe(1);
      const [note] = edit.spec.frames[0]!.elements;
      expect(note).toMatchObject({
        id: "a1",
        kind: "sticky",
        content: "Pipeline planen",
        color: "#d3f9d8",
        rotation: 3,
        box: { x: 30, y: 40 }
      });
    }
  );

  it("applies the other fields of the same update to the new kind", () => {
    const edit = applyWhiteboardOps(plainText(), [
      { op: "update", id: "a1", kind: "sticky", color: "pink", text: "Pipeline bis Freitag" }
    ]);
    expect(edit.spec.frames[0]!.elements[0]).toMatchObject({
      kind: "sticky",
      color: "#fcc2d7",
      content: "Pipeline bis Freitag"
    });
  });

  it("turns a note into a card or a shape and back to text", () => {
    const note = applyWhiteboardOps(plainText(), [{ op: "update", id: "a1", kind: "sticky" }]).spec;
    const card = applyWhiteboardOps(note, [
      { op: "update", id: "a1", kind: "card", assignee: "Anna" }
    ]).spec.frames[0]!.elements[0];
    expect(card).toMatchObject({
      kind: "card",
      title: "Pipeline planen",
      assignee: "Anna",
      color: "#2e9d57"
    });
    const shape = applyWhiteboardOps(note, [{ op: "update", id: "a1", shape: "diamond" }]).spec
      .frames[0]!.elements[0];
    expect(shape).toMatchObject({
      kind: "shape",
      shape: "diamond",
      fill: "#d3f9d8",
      content: "Pipeline planen"
    });
    const text = applyWhiteboardOps(note, [{ op: "update", id: "a1", kind: "text" }]).spec
      .frames[0]!.elements[0];
    expect(text).toMatchObject({ kind: "text", color: "#2e9d57", content: "Pipeline planen" });
  });

  it("keeps a mind-map node, a table, or a stroke and says so instead of a silent no-op", () => {
    const map = applyWhiteboardOps(normalizeWhiteboardSpec({ title: "B" }).spec, [
      { op: "add", mindmap: "Cloud", children: ["Kosten"] }
    ]).spec;
    const node = applyWhiteboardOps(map, [{ op: "update", id: "el_kosten", kind: "sticky" }]);
    expect(node.dropped).toEqual([
      expect.stringMatching(
        /^element "el_kosten" stays a mind-map node \(asked: sticky\): .*\{op:"remove", id\}/
      )
    ]);
    expect(
      node.spec.frames
        .flatMap((frame) => frame.elements)
        .concat(node.spec.elements ?? [])
        .find((element) => element.id === "el_kosten")?.kind
    ).toBe("shape");
    const table = normalizeWhiteboardSpec({
      frames: [{ name: "F", elements: [{ id: "t", table: [["a", "b"]] }] }]
    }).spec;
    expect(
      applyWhiteboardOps(table, [{ op: "update", id: "t", sticky: true }]).dropped[0]
    ).toContain('element "t" stays a table');
  });

  it("does not change a kind for words alone, so a text update on a note keeps the note", () => {
    const note = applyWhiteboardOps(plainText(), [{ op: "update", id: "a1", kind: "sticky" }]).spec;
    const edit = applyWhiteboardOps(note, [{ op: "update", id: "a1", text: "Neu" }]);
    expect(edit.spec.frames[0]!.elements[0]).toMatchObject({ kind: "sticky", content: "Neu" });
    expect(edit.dropped).toEqual([]);
  });

  it("names the element when an update sends a color it cannot read", () => {
    const edit = applyWhiteboardOps(plainText(), [{ op: "update", id: "a1", color: "grün" }]);
    expect(edit.dropped).toEqual([
      expect.stringMatching(/^element "a1": color "grün" is not a board color/)
    ]);
  });
});
