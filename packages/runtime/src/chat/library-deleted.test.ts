import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  DELETED_RETENTION_MS,
  deletedEntryFiles,
  deletedEntryRoot,
  listDeletedFiles,
  readDeletedFile,
  stashLibraryEntry
} from "./library-deleted.js";

function stash(name: string) {
  const root = makeTempDirSync("mokun-library-deleted-");
  const entryDir = path.join(root, "library", name);
  fs.mkdirSync(entryDir, { recursive: true });
  fs.writeFileSync(path.join(entryDir, "a.txt"), "x");
  const record = stashLibraryEntry({
    projectRoot: root,
    entryDir,
    name,
    facts: {},
    move: (from, to) => fs.renameSync(from, to)
  });
  return { root, id: record.id, file: path.join(deletedEntryFiles(root, record.id)!, "a.txt") };
}

describe("recently deleted library entries", () => {
  it("lists and keeps an entry whose name holds two dots", () => {
    const p = stash("Report v1..final");
    expect(listDeletedFiles(p.root).map((record) => record.name)).toEqual(["Report v1..final"]);
    expect(readDeletedFile(p.root, p.id)?.ref).toBe("library/Report v1..final");
    expect(fs.existsSync(p.file)).toBe(true);
  });

  it("keeps the files of an unreadable record until the retention has passed", () => {
    const p = stash("notes");
    fs.writeFileSync(path.join(deletedEntryRoot(p.root, p.id)!, "record.json"), "{ cut off");
    expect(listDeletedFiles(p.root)).toEqual([]);
    expect(fs.existsSync(p.file)).toBe(true);

    listDeletedFiles(p.root, Date.now() + DELETED_RETENTION_MS + 60_000);
    expect(fs.existsSync(p.file)).toBe(false);
  });

  it("drops a record whose files were moved back", () => {
    const p = stash("notes");
    fs.rmSync(deletedEntryFiles(p.root, p.id)!, { recursive: true });
    expect(listDeletedFiles(p.root)).toEqual([]);
    expect(fs.existsSync(deletedEntryRoot(p.root, p.id)!)).toBe(false);
  });
});
