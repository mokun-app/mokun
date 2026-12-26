import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { composerCommandFromInput } from "../agent/commands.js";
import { CHAT_ARTIFACT_CREATE } from "../tools/chat-tool-groups.js";
import { resolveChatToolSurface } from "../tools/chat-tool-surface.js";
import { saveWhiteboardContent } from "../tools/artifact/artifact-whiteboard-save.js";
import { WHITEBOARD_EDITOR_ID, readWhiteboardDocument } from "./whiteboard-document.js";
import { WHITEBOARD_EDITOR_BUNDLE } from "./whiteboard-editor-bundle.generated.js";
import { executeBuiltinTool } from "../tools/definitions/handlers/builtin-tool-executor.js";
import { webFetchPageFromContent } from "../tools/web/web-fetch-result.js";
import { makeTempDir } from "@mokun/core/test-support";

async function call(workspaceRoot: string, name: string, args: Record<string, unknown>) {
  return executeBuiltinTool(
    {
      workspaceRoot,
      webSearch: {
        search: async () => "",
        fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
      }
    },
    {
      id: `call_${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(args) }
    }
  );
}

describe("whiteboard routing", () => {
  it("the /whiteboard slash command prefers the whiteboard tool", () => {
    expect(composerCommandFromInput("/whiteboard nordlicht festival")).toMatchObject({
      id: "whiteboard",
      preferredTool: "create_whiteboard_artifact",
      artifactType: "whiteboard"
    });
  });

  it("is an artifact-create member and always on the fixed chat surface", () => {
    expect(CHAT_ARTIFACT_CREATE).toContain("create_whiteboard_artifact");
    expect(resolveChatToolSurface()).toContain("create_whiteboard_artifact");
  });
});

describe("saveWhiteboardContent — one save site", () => {
  it("writes HTML + spec + manifest pointer and versions both files together", async () => {
    const workspaceRoot = await makeTempDir("mokun-whiteboard-");
    const abs = path.join(workspaceRoot, "artifacts", "festival", "index.html");
    const rel = "artifacts/festival/index.html";
    const specAbs = abs.replace(
      /index\.html$/,
      path.join(".mokun", "specs", "index.html.whiteboard.json")
    );

    const first = await saveWhiteboardContent(
      workspaceRoot,
      abs,
      rel,
      {
        title: "Nordlicht Festival",
        board: { color: "#f5f2ea" },
        frames: [
          {
            id: "poster",
            name: "Poster",
            box: { x: 40, y: 20, width: 600, height: 400 },
            elements: []
          }
        ]
      },
      { mode: "created" }
    );
    expect(first.saved.manifest.template).toBe("whiteboard");
    expect(first.saved.manifest.spec).toEqual({
      kind: "whiteboard",
      schemaVersion: 1,
      path: "artifacts/festival/.mokun/specs/index.html.whiteboard.json"
    });

    const specOnDisk = JSON.parse(await readFile(specAbs, "utf8"));
    expect(specOnDisk.frames[0].id).toBe("poster");
    const html = await readFile(abs, "utf8");
    expect(html).toContain('data-mokun-frame="poster"');
    // The saved file carries the committed editor bundle, so it opens editable anywhere.
    expect(html).toContain(`id="${WHITEBOARD_EDITOR_ID}"`);
    expect(html).toContain(WHITEBOARD_EDITOR_BUNDLE.slice(0, 120));

    // Second save with a changed title versions BOTH previous files.
    const second = await saveWhiteboardContent(
      workspaceRoot,
      abs,
      rel,
      { title: "Nordlicht Festival v2", frames: [{ id: "poster", elements: [] }] },
      { mode: "created" }
    );
    expect(second.saved.manifest.versions.length).toBe(1);
    const versionDir = abs.replace(/index\.html$/, path.join(".mokun", "versions", "index.html"));
    const versionFiles = await readdir(versionDir);
    expect(versionFiles.some((file) => file.endsWith(".html"))).toBe(true);
    expect(versionFiles.some((file) => file.endsWith(".spec.json"))).toBe(true);

    // Checkpoint recorded both paths (fake recordBeforeWrite).
    const recorded: string[] = [];
    await saveWhiteboardContent(
      workspaceRoot,
      abs,
      rel,
      { frames: [{ id: "poster", elements: [] }] },
      {
        mode: "updated",
        checkpointManager: { recordBeforeWrite: (filePath) => recorded.push(filePath) }
      }
    );
    expect(recorded.some((file) => file.endsWith(".whiteboard.json"))).toBe(true);
    expect(recorded.some((file) => file.endsWith("index.html"))).toBe(true);

    // Note text is never on the visible board; the file embeds the full spec
    // (it is an editable board), so the note travels in its data block only.
    await saveWhiteboardContent(
      workspaceRoot,
      abs,
      rel,
      { frames: [{ id: "poster", notes: "presenter note", elements: [] }] },
      { mode: "updated" }
    );
    const htmlAfterNotes = await readFile(abs, "utf8");
    const specAfterNotes = JSON.parse(await readFile(specAbs, "utf8"));
    const boardMarkup = htmlAfterNotes.slice(
      htmlAfterNotes.indexOf("<body>"),
      htmlAfterNotes.indexOf('<script id="mokun-whiteboard-editor"')
    );
    expect(boardMarkup).not.toContain("presenter note");
    expect(readWhiteboardDocument(htmlAfterNotes)?.spec.frames[0]?.notes).toBe("presenter note");
    expect(specAfterNotes.frames[0].notes).toBe("presenter note");
  });
});

describe("create_whiteboard_artifact round-trip (Phase 7)", () => {
  it("keeps omitted notes, boxes, and strokes on a model update", async () => {
    const workspaceRoot = await makeTempDir("mokun-whiteboard-rt-");
    const first = JSON.parse(
      await call(workspaceRoot, "create_whiteboard_artifact", {
        path: "artifacts/board/index.html",
        whiteboard: {
          title: "Board",
          frames: [
            {
              id: "poster",
              name: "Poster",
              box: { x: 40, y: 20, width: 600, height: 400 },
              notes: "presenter note",
              elements: [
                {
                  kind: "stroke",
                  points: [
                    { x: 0, y: 0 },
                    { x: 10, y: 5 }
                  ],
                  color: "#e0501a",
                  width: 2
                }
              ]
            }
          ]
        }
      })
    );
    expect(first.success).toBe(true);
    expect(first.writtenPaths).toContain("artifacts/board/.mokun/specs/index.html.whiteboard.json");

    // Update omits box, elements (the stroke), and notes for the matching frame.
    const second = JSON.parse(
      await call(workspaceRoot, "create_whiteboard_artifact", {
        path: "artifacts/board/index.html",
        whiteboard: { frames: [{ id: "poster", name: "Poster (edit)" }] }
      })
    );
    expect(second.success).toBe(true);
    const specPath = path.join(
      workspaceRoot,
      "artifacts/board/.mokun/specs/index.html.whiteboard.json"
    );
    const onDisk = async () => JSON.parse(await readFile(specPath, "utf8"));
    const frame = (await onDisk()).frames.find((entry: { id: string }) => entry.id === "poster");
    expect(frame.name).toBe("Poster (edit)");
    expect(frame.notes).toBe("presenter note");
    expect(frame.box).toEqual({ x: 40, y: 20, width: 600, height: 400 });
    expect(frame.elements.some((element: { kind: string }) => element.kind === "stroke")).toBe(
      true
    );

    // Explicit notes:"" clears it.
    const third = JSON.parse(
      await call(workspaceRoot, "create_whiteboard_artifact", {
        path: "artifacts/board/index.html",
        whiteboard: { frames: [{ id: "poster", notes: "" }] }
      })
    );
    expect(third.success).toBe(true);
    expect(
      (await onDisk()).frames.find((entry: { id: string }) => entry.id === "poster").notes ?? ""
    ).toBe("");
  });

  it("reports a save that left the board as it was as `unchanged`", async () => {
    const workspaceRoot = await makeTempDir("mokun-whiteboard-unchanged-");
    const board = {
      path: "artifacts/board/index.html",
      whiteboard: {
        title: "Board",
        frames: [{ id: "ideas", name: "Ideas", elements: [{ kind: "sticky", text: "One" }] }]
      }
    };
    const first = JSON.parse(await call(workspaceRoot, "create_whiteboard_artifact", board));
    expect(first.success).toBe(true);
    expect(first.unchanged).toBeUndefined();

    const again = JSON.parse(await call(workspaceRoot, "create_whiteboard_artifact", board));
    expect(again.success).toBe(true);
    expect(again.unchanged).toBe(true);
    expect(again.message).toContain(
      `Nothing changed: ${first.path} already holds exactly this content`
    );

    const changed = JSON.parse(
      await call(workspaceRoot, "create_whiteboard_artifact", {
        path: board.path,
        whiteboard: { frames: [{ id: "ideas", name: "Ideas (renamed)" }] }
      })
    );
    expect(changed.success).toBe(true);
    expect(changed.unchanged).toBeUndefined();
  });
});
