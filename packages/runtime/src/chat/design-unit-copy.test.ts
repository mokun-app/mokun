import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { readArtifactComments, updateArtifactComments } from "./artifact-comments.js";
import { readLineage } from "../tools/artifact/artifact-lineage.js";
import { saveWhiteboardContent } from "../tools/artifact/artifact-whiteboard-save.js";
import { loadWhiteboardSpec } from "../tools/artifact/artifact-whiteboard-read.js";
import { copyArtifactUnit, unitVersion } from "./design-unit-copy.js";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const anchor = (selector: string) => ({
  selector,
  label: selector,
  rect: { x: 0, y: 0, width: 10, height: 10 },
  viewport: { width: 100, height: 100 }
});

/** Adds a pin to `page` and returns its id. */
function pin(page: string, selector: string, text: string): string {
  const before = readArtifactComments(page);
  const result = updateArtifactComments(page, before.revision, [
    { op: "add", anchor: anchor(selector), text }
  ]);
  if (!result.ok) throw new Error("pin was refused");
  return result.file.comments.at(-1)?.id ?? "";
}

const lineage = {
  source: { kind: "chat" as const, projectId: "chat-1", sessionId: "sess-a", ref: "artifacts/x" },
  target: { kind: "design" as const, projectId: "design-1", ref: "artifacts/x" }
};

describe("copyArtifactUnit whiteboards", () => {
  it.each([
    ["a folder unit", "artifacts/flow", "flow.html"],
    ["a loose page", "artifacts/flow.html", ""]
  ])("keeps the board of %s editable", async (_label, unit, page) => {
    const root = makeTempDirSync("unit-copy-board-");
    const rel = page ? `${unit}/${page}` : unit;
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    await saveWhiteboardContent(
      root,
      path.join(root, rel),
      rel,
      { title: "Flow", elements: [{ id: "a", kind: "sticky", content: "note" }] },
      { mode: "created" }
    );
    const dest = path.join(makeTempDirSync("unit-copy-board-dest-"), "flow");

    copyArtifactUnit(root, unit, dest);

    const loaded = await loadWhiteboardSpec(path.join(dest, "flow.html"));
    expect(loaded?.spec.elements?.map((element) => element.id)).toEqual(["a"]);
  });
});

describe("copyArtifactUnit into a code folder", () => {
  it("leaves a whiteboard's spec and manifest out of the repository", async () => {
    const root = makeTempDirSync("unit-copy-code-");
    const rel = "artifacts/flow/flow.html";
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    await saveWhiteboardContent(
      root,
      path.join(root, rel),
      rel,
      { title: "Flow" },
      { mode: "created", sourcePrompt: "sketch the flow" }
    );
    const repo = makeTempDirSync("unit-copy-code-repo-");
    const dest = path.join(repo, "flow");

    copyArtifactUnit(root, "artifacts/flow", dest, {
      ...lineage,
      target: { kind: "code", path: repo, ref: "flow" }
    });

    expect(existsSync(path.join(dest, "flow.html"))).toBe(true);
    expect(readdirSync(path.join(dest, ".mokun"))).toEqual(["lineage.json"]);
  });
});

describe("copyArtifactUnit lineage", () => {
  it("records source, target and the source's version beside the copy", () => {
    const source = makeTempDirSync("unit-copy-source-");
    write(path.join(source, "artifacts", "x", "index.html"), "<title>X</title>");
    write(path.join(source, "artifacts", "x", ".mokun", "thumb.png"), "png");
    const dest = path.join(makeTempDirSync("unit-copy-dest-"), "artifacts", "x");

    copyArtifactUnit(source, "artifacts/x", dest, lineage);

    const record = readLineage(dest);
    expect(record).toMatchObject(lineage);
    expect(record?.base).toEqual(unitVersion(source, "artifacts/x"));
    expect(Date.parse(record?.at ?? "")).toBeGreaterThan(0);
    // The chat's own `.mokun/` stays behind.
    expect(existsSync(path.join(dest, ".mokun", "thumb.png"))).toBe(false);
  });

  it("changes the version when a file changes, and not when only .mokun does", () => {
    const source = makeTempDirSync("unit-copy-version-");
    const page = path.join(source, "artifacts", "x", "index.html");
    write(page, "one");
    const first = unitVersion(source, "artifacts/x");

    write(path.join(source, "artifacts", "x", ".mokun", "thumb.png"), "png");
    expect(unitVersion(source, "artifacts/x").hash).toBe(first.hash);

    write(page, "two");
    utimesSync(page, new Date(), new Date(Date.now() + 5000));
    const second = unitVersion(source, "artifacts/x");
    expect(second.hash).not.toBe(first.hash);
    expect(second.modifiedAt).toBeGreaterThan(first.modifiedAt);
  });

  it("versions a loose page together with the files it references", () => {
    const source = makeTempDirSync("unit-copy-loose-");
    write(path.join(source, "artifacts", "flyer.html"), '<link rel="stylesheet" href="flyer.css">');
    write(path.join(source, "artifacts", "flyer.css"), "p{}");
    const first = unitVersion(source, "artifacts/flyer.html");

    write(path.join(source, "artifacts", "flyer.css"), "p{color:red}");

    expect(unitVersion(source, "artifacts/flyer.html").hash).not.toBe(first.hash);
  });

  it("carries the open pins of a folder's pages and leaves resolved and sent ones", () => {
    const source = makeTempDirSync("unit-copy-pins-");
    const page = path.join(source, "artifacts", "x", "index.html");
    write(page, "<h1>Title</h1><p>Body</p>");
    const open = pin(page, "h1", "bigger");
    const resolved = pin(page, "p", "typo");
    const sent = pin(page, "h1", "sent already");
    const base = readArtifactComments(page).revision;
    updateArtifactComments(page, base, [
      { op: "update", id: resolved, resolved: true },
      { op: "mark_sent", ids: [sent] }
    ]);
    const dest = path.join(makeTempDirSync("unit-copy-pins-dest-"), "artifacts", "x");

    copyArtifactUnit(source, "artifacts/x", dest, lineage);

    const carried = readArtifactComments(path.join(dest, "index.html")).comments;
    expect(carried.map((comment) => comment.id)).toEqual([open]);
    expect(carried[0]).toMatchObject({ text: "bigger", anchor: { selector: "h1" } });
    // The source keeps all three.
    expect(readArtifactComments(page).comments).toHaveLength(3);
  });

  it("carries the pins of a loose page and none to code", () => {
    const source = makeTempDirSync("unit-copy-loose-pins-");
    const page = path.join(source, "artifacts", "flyer.html");
    write(page, "<h1>Flyer</h1>");
    pin(page, "h1", "bigger");
    const toDesign = path.join(makeTempDirSync("unit-copy-loose-dest-"), "flyer");
    const toCode = path.join(makeTempDirSync("unit-copy-code-dest-"), "flyer");

    copyArtifactUnit(source, "artifacts/flyer.html", toDesign, lineage);
    copyArtifactUnit(source, "artifacts/flyer.html", toCode, {
      ...lineage,
      target: { kind: "code", path: "/work/app", ref: ".mokun/design-handoff/x/pages/flyer" }
    });

    expect(readArtifactComments(path.join(toDesign, "flyer.html")).comments).toHaveLength(1);
    expect(readFileSync(path.join(toCode, ".mokun", "lineage.json"), "utf8")).toContain('"code"');
    expect(existsSync(path.join(toCode, ".mokun", "specs"))).toBe(false);
  });

  it("copies without a record when no lineage is given", () => {
    const source = makeTempDirSync("unit-copy-plain-");
    write(path.join(source, "artifacts", "x", "index.html"), "x");
    const dest = path.join(makeTempDirSync("unit-copy-plain-dest-"), "x");

    copyArtifactUnit(source, "artifacts/x", dest);

    expect(readLineage(dest)).toBeNull();
  });
});
