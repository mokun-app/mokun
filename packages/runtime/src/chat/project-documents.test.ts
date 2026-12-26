import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { listChatFiles, listProjectArtifacts } from "./chat-files.js";
import { chatProjectLibraryRoot } from "../workspace/chat-session-layout.js";
import { addProjectContextFile } from "./project-context-files.js";
import {
  MAX_PROJECT_DOCUMENTS,
  dropDocumentRefs,
  inContextRefs,
  readProjectDocuments,
  resolveLibraryDocument,
  setFileInContext
} from "./project-documents.js";

function write(file: string, content = "x"): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function project(documents: unknown[] = []) {
  const root = makeTempDirSync("mokun-project-documents-");
  write(
    path.join(root, ".mokun-chat-project.json"),
    JSON.stringify({ id: "p1", name: "P", documents })
  );
  return { root, library: chatProjectLibraryRoot(root) };
}

describe("marking a project file In context", () => {
  it.each(['{ "id": "p1", "name": "P"', '["not a record"]'])(
    "leaves a manifest it cannot read as it is: %s",
    (content) => {
      const p = project();
      write(path.join(p.library, "plan", "plan.md"), "# plan");
      const manifest = path.join(p.root, ".mokun-chat-project.json");
      write(manifest, content);

      expect(setFileInContext(p.root, "library/plan/plan.md", true)).toEqual({
        success: false,
        error: "the project record cannot be read"
      });
      expect(fs.readFileSync(manifest, "utf8")).toBe(content);
    }
  );

  it("marks and unmarks a library file without copying or deleting it, idempotently", () => {
    const p = project();
    write(path.join(p.library, "plan", "plan.md"), "# plan");

    expect(setFileInContext(p.root, "library/plan/plan.md", true)).toEqual({
      success: true,
      inContext: true,
      changed: true
    });
    expect(setFileInContext(p.root, "library/plan/plan.md", true)).toMatchObject({
      changed: false
    });
    expect(readProjectDocuments(p.root)).toMatchObject([
      {
        name: "plan.md",
        ref: "library/plan/plan.md",
        storedPath: "library/plan/plan.md",
        sizeBytes: 6
      }
    ]);
    expect(inContextRefs(p.root)).toEqual(new Set(["library/plan/plan.md"]));
    expect(fs.existsSync(path.join(p.root, "documents"))).toBe(false);

    expect(setFileInContext(p.root, "library/plan/plan.md", false)).toMatchObject({
      changed: true
    });
    expect(setFileInContext(p.root, "library/plan/plan.md", false)).toMatchObject({
      changed: false
    });
    expect(readProjectDocuments(p.root)).toEqual([]);
    expect(fs.readFileSync(path.join(p.library, "plan", "plan.md"), "utf8")).toBe("# plan");
  });

  it("refuses what is no regular file of the library: other refs, hidden parts, folders, links out", () => {
    const p = project();
    write(path.join(p.library, "plan", "plan.md"));
    write(path.join(p.library, "plan", ".mokun", "lineage.json"), "{}");
    write(path.join(p.root, "chats", "s", "artifacts", "a.md"));
    const outside = path.join(makeTempDirSync("mokun-project-documents-out-"), "secret.md");
    write(outside);
    fs.symlinkSync(outside, path.join(p.library, "plan", "link.md"));

    for (const ref of [
      "library/plan",
      "library/plan/missing.md",
      "library/plan/.mokun/lineage.json",
      "library/plan/link.md",
      "library/../chats/s/artifacts/a.md",
      "chats/s/artifacts/a.md",
      "library/plan/plan.md/"
    ]) {
      expect(setFileInContext(p.root, ref, true)).toMatchObject({ success: false });
    }
    expect(readProjectDocuments(p.root)).toEqual([]);
    expect(resolveLibraryDocument(p.root, "library/plan/plan.md")).toBe(
      path.join(p.library, "plan", "plan.md")
    );
  });

  it("applies the document cap and the size cap", () => {
    const rows = Array.from({ length: MAX_PROJECT_DOCUMENTS }, (_, index) => ({
      id: `d${index}`,
      storedPath: `documents/${index}.md`
    }));
    const full = project(rows);
    write(path.join(full.library, "plan", "plan.md"));
    expect(setFileInContext(full.root, "library/plan/plan.md", true)).toMatchObject({
      success: false,
      error: expect.stringContaining("50")
    });

    const big = project();
    const file = path.join(big.library, "huge", "huge.bin");
    write(file);
    fs.truncateSync(file, 25 * 1024 * 1024 + 1);
    expect(setFileInContext(big.root, "library/huge/huge.bin", true)).toMatchObject({
      success: false,
      error: "file too large"
    });
  });

  it("drops the rows of a deleted entry and nothing else", () => {
    const p = project([{ id: "old", storedPath: "documents/old.txt", name: "old.txt" }]);
    write(path.join(p.library, "plan", "a.md"));
    write(path.join(p.library, "plan-2", "b.md"));
    setFileInContext(p.root, "library/plan/a.md", true);
    setFileInContext(p.root, "library/plan-2/b.md", true);

    expect(dropDocumentRefs(p.root, "library/plan/")).toBe(1);
    expect(readProjectDocuments(p.root).map((row) => row.storedPath)).toEqual([
      "documents/old.txt",
      "library/plan-2/b.md"
    ]);
  });
});

describe("adding a file as a document", () => {
  it("copies it into a new library entry and marks it; a refused mark leaves no copy behind", () => {
    const p = project();
    const source = path.join(makeTempDirSync("mokun-project-documents-src-"), "brief.txt");
    write(source, "the brief");

    const added = addProjectContextFile({ projectRoot: p.root, sourcePath: source });
    expect(added).toMatchObject({
      success: true,
      ref: "library/brief/brief.txt",
      name: "brief.txt"
    });
    expect(fs.readFileSync(source, "utf8")).toBe("the brief");
    expect(inContextRefs(p.root)).toEqual(new Set(["library/brief/brief.txt"]));

    const again = addProjectContextFile({ projectRoot: p.root, sourcePath: source });
    expect(again).toMatchObject({ success: true, ref: "library/brief-2/brief.txt" });

    const full = project(
      Array.from({ length: MAX_PROJECT_DOCUMENTS }, (_, index) => ({
        id: `d${index}`,
        storedPath: `documents/${index}.md`
      }))
    );
    expect(addProjectContextFile({ projectRoot: full.root, sourcePath: source })).toMatchObject({
      success: false
    });
    expect(fs.existsSync(full.library)).toBe(false);
  });
});

describe("listings", () => {
  it("report inContext on library files and list older copies as document entries of the project", () => {
    const p = project([{ id: "old", storedPath: "documents/old.txt", name: "old.txt" }]);
    write(path.join(p.root, "documents", "old.txt"), "older");
    write(path.join(p.library, "plan", "plan.md"));
    write(path.join(p.library, "other", "other.md"));
    setFileInContext(p.root, "library/plan/plan.md", true);

    const own = listChatFiles(p.root, "sess-a").entries;
    expect(own.find((entry) => entry.path === "library/plan/plan.md")?.inContext).toBe(true);
    expect(own.find((entry) => entry.path === "library/other/other.md")).not.toHaveProperty(
      "inContext"
    );
    expect(own.some((entry) => entry.path === "documents/old.txt")).toBe(false);

    const { entries } = listProjectArtifacts([{ projectId: "p1", projectRoot: p.root }]);
    const byPath = new Map(entries.map((entry) => [entry.path, entry]));
    expect(byPath.get("library/plan/plan.md")).toMatchObject({ area: "library", inContext: true });
    expect(byPath.get("library/other/other.md")).not.toHaveProperty("inContext");
    expect(byPath.get("documents/old.txt")).toMatchObject({
      area: "document",
      inContext: true,
      origin: { kind: "user" },
      projectId: "p1",
      absolutePath: path.join(p.root, "documents", "old.txt"),
      size: 5
    });
  });
});
