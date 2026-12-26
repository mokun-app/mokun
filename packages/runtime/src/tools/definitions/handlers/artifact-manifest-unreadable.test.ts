import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { artifactSummary, readArtifactManifest } from "../../artifact/artifact-manifest.js";
import { saveArtifactContent, setArtifactBoardHidden } from "../../artifact/artifact-save.js";
import { saveWhiteboardContent } from "../../artifact/artifact-whiteboard-save.js";
import { loadWhiteboardSpec } from "../../artifact/artifact-whiteboard-read.js";
import { handleCreateWhiteboardArtifact } from "./whiteboard-tool-handler.js";

const rel = "artifacts/harbor/harbor.html";

async function savedBoard() {
  const root = makeTempDirSync("board-manifest-");
  const abs = path.join(root, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  await saveWhiteboardContent(
    root,
    abs,
    rel,
    { title: "Harbor", elements: [{ id: "a", kind: "sticky", content: "tide table" }] },
    { mode: "created" }
  );
  const meta = path.join(path.dirname(abs), ".mokun");
  const manifest = path.join(meta, "harbor.html.artifact.json");
  const sidecar = path.join(meta, "specs", "harbor.html.whiteboard.json");
  return { root, abs, manifest, sidecar };
}

function contents(...files: string[]): string[] {
  return files.map((file) => readFileSync(file, "utf8"));
}

describe("a whiteboard whose manifest is damaged", () => {
  it.each(["{ cut off", "", "[]"])("is still read as the board (%j)", async (damage) => {
    const { root, abs, manifest } = await savedBoard();
    writeFileSync(manifest, damage);

    const board = await loadWhiteboardSpec(abs);

    expect(board?.spec.elements?.map((element) => element.id)).toEqual(["a"]);
    expect((await artifactSummary(root, abs, rel)).manifest).toEqual({ specKind: "whiteboard" });
  });

  it.each([
    [
      "an edit op",
      (root: string) =>
        handleCreateWhiteboardArtifact(
          root,
          { path: rel, ops: [{ op: "add", sticky: "second note" }] },
          {}
        )
    ],
    ["hiding it from its board", (_: string, abs: string) => setArtifactBoardHidden(abs, rel, true)]
  ])("writes a good record again with the next save: %s", async (_, save) => {
    const { root, abs, manifest } = await savedBoard();
    writeFileSync(manifest, "{ cut off");

    await save(root, abs);

    expect((await readArtifactManifest(abs))?.spec?.kind).toBe("whiteboard");
    expect((await loadWhiteboardSpec(abs))?.spec.elements?.[0]?.id).toBe("a");
  });

  it("refuses every write when the other files do not say what it is", async () => {
    const { root, abs, manifest, sidecar } = await savedBoard();
    writeFileSync(manifest, "{ cut off");
    writeFileSync(abs, "<html><body>something else</body></html>");
    const before = contents(abs, manifest, sidecar);
    const refused = "Save under a new path, or delete that record";

    await expect(
      saveWhiteboardContent(root, abs, rel, { title: "New" }, { mode: "created" })
    ).rejects.toThrow(refused);
    await expect(
      saveArtifactContent(root, abs, rel, "<html><body>page</body></html>", { mode: "updated" })
    ).rejects.toThrow(refused);
    await expect(setArtifactBoardHidden(abs, rel, true)).rejects.toThrow(refused);

    expect(contents(abs, manifest, sidecar)).toEqual(before);
  });

  it("tells a failed read apart from a damaged file", async () => {
    const { root, abs, manifest } = await savedBoard();
    rmSync(manifest);
    mkdirSync(manifest);

    expect((await loadWhiteboardSpec(abs))?.spec.title).toBe("Harbor");
    await expect(
      saveWhiteboardContent(root, abs, rel, { title: "New" }, { mode: "updated" })
    ).rejects.toThrow("try again");
    expect(await readArtifactManifest(abs)).toBeNull();
  });

  it("is a board when the record is missing, and the next save writes a new one", async () => {
    const { root, abs, manifest } = await savedBoard();
    rmSync(manifest);

    const board = await loadWhiteboardSpec(abs);
    expect(board?.spec.title).toBe("Harbor");
    await saveWhiteboardContent(root, abs, rel, board!.spec, {
      mode: "updated",
      baseRevision: board!.revision
    });

    expect((await readArtifactManifest(abs))?.spec?.kind).toBe("whiteboard");
  });

  it("leaves a plain page a plain page, and saves it again", async () => {
    const root = makeTempDirSync("page-manifest-");
    const abs = path.join(root, rel);
    await saveArtifactContent(root, abs, rel, "<html><body>menu</body></html>", {
      mode: "created"
    });
    writeFileSync(path.join(path.dirname(abs), ".mokun", "harbor.html.artifact.json"), "{ cut");

    expect(await loadWhiteboardSpec(abs)).toBeNull();
    expect((await artifactSummary(root, abs, rel)).manifest).toBeUndefined();
    await saveArtifactContent(root, abs, rel, "<html><body>new menu</body></html>", {
      mode: "updated"
    });
    expect(await readArtifactManifest(abs)).toMatchObject({ path: rel, type: "html" });
  });
});
