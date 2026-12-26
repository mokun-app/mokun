import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { saveWhiteboardContent } from "../../artifact/artifact-whiteboard-save.js";
import { loadWhiteboardSpec } from "../../artifact/artifact-whiteboard-read.js";

const rel = "artifacts/flow/flow.html";

async function savedBoard() {
  const root = makeTempDirSync("board-load-");
  const abs = path.join(root, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  const first = await saveWhiteboardContent(
    root,
    abs,
    rel,
    { title: "Flow", elements: [{ id: "a", kind: "sticky", content: "note" }] },
    { mode: "created" }
  );
  const sidecar = path.join(path.dirname(abs), ".mokun", "specs", "flow.html.whiteboard.json");
  return { root, abs, sidecar, first };
}

describe("loadWhiteboardSpec with a sidecar it cannot use", () => {
  it.each(["{ not json", "", "[]"])(
    "answers %j from the board inside the HTML and leaves the file alone",
    async (content) => {
      const { abs, sidecar } = await savedBoard();
      writeFileSync(sidecar, content);

      const loaded = await loadWhiteboardSpec(abs);

      expect(loaded?.spec.elements?.map((element) => element.id)).toEqual(["a"]);
      expect(readFileSync(sidecar, "utf8")).toBe(content);
      expect((await loadWhiteboardSpec(abs))?.revision).toBe(loaded?.revision);
    }
  );

  it("answers a missing sidecar from the board inside the HTML", async () => {
    const { abs, sidecar, first } = await savedBoard();
    rmSync(sidecar);

    expect((await loadWhiteboardSpec(abs))?.revision).toBe(first.revision);
  });

  it("refuses when neither holds a board, so no new one is written over it", async () => {
    const { root, abs, sidecar } = await savedBoard();
    writeFileSync(sidecar, "{ not json");
    writeFileSync(abs, "<html>cut off");

    await expect(loadWhiteboardSpec(abs)).rejects.toThrow("left untouched");
    await expect(
      saveWhiteboardContent(
        root,
        abs,
        rel,
        { title: "New" },
        { mode: "created", baseRevision: null }
      )
    ).rejects.toThrow("left untouched");
    expect(readFileSync(sidecar, "utf8")).toBe("{ not json");
    expect(readFileSync(abs, "utf8")).toBe("<html>cut off");
  });

  it("refuses a sidecar the system will not let it read", async () => {
    const { abs, sidecar } = await savedBoard();
    rmSync(sidecar);
    mkdirSync(sidecar);

    await expect(loadWhiteboardSpec(abs)).rejects.toThrow("left untouched");
  });

  it("is no board when there is neither a sidecar nor a board in the HTML", async () => {
    const { abs, sidecar } = await savedBoard();
    rmSync(sidecar);
    writeFileSync(abs, "<html></html>");

    expect(await loadWhiteboardSpec(abs)).toBeNull();
  });
});
