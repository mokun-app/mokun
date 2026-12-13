import { describe, expect, it } from "vitest";
import {
  folderChangedDirs,
  folderDisplayName,
  folderMarks,
  freshChangePath,
  readWorkingFolderStatus,
  type FolderChange
} from "./working-folder.js";

const change = (
  path: string,
  kind: FolderChange["change"],
  runId = "run-1",
  undoPath = `/Users/me/notes/${path}`
): FolderChange => ({ path, change: kind, runId, undoPath });

describe("readWorkingFolderStatus", () => {
  it("decodes root, access and changes and drops malformed rows", () => {
    expect(
      readWorkingFolderStatus({
        success: true,
        root: "/Users/me/notes",
        access: "write",
        changes: [
          { path: "a.md", change: "created", runId: "r1", undoPath: "/Users/me/notes/a.md" },
          { path: "b.md", change: "renamed", runId: "r1", undoPath: "/x" },
          { path: "", change: "modified", runId: "r1", undoPath: "/x" },
          { path: "c.md", change: "modified", runId: "r2" },
          "junk"
        ],
        truncated: true
      })
    ).toEqual({
      root: "/Users/me/notes",
      access: "write",
      changes: [change("a.md", "created", "r1")],
      truncated: true
    });
  });

  it("treats anything but an explicit write grant as read-only", () => {
    expect(readWorkingFolderStatus({ success: true, root: "/f", access: "read" })?.access).toBe(
      "read"
    );
    expect(readWorkingFolderStatus({ success: true, root: "/f" })).toMatchObject({
      access: "read",
      changes: [],
      truncated: false
    });
  });

  it("is null without a folder, on failure and on a malformed answer", () => {
    expect(readWorkingFolderStatus({ success: true })).toBeNull();
    expect(readWorkingFolderStatus({ success: false, root: "/f" })).toBeNull();
    expect(readWorkingFolderStatus(null)).toBeNull();
    expect(readWorkingFolderStatus([])).toBeNull();
  });
});

describe("folderMarks", () => {
  it("maps created to new and modified to changed, with no git letters", () => {
    const marks = folderMarks([
      change("a.md", "created"),
      change("docs/b.md", "modified"),
      change("old.md", "deleted")
    ]);
    expect([...marks]).toEqual([
      ["a.md", "new"],
      ["docs/b.md", "changed"]
    ]);
  });
});

describe("folderChangedDirs", () => {
  it("rolls changes still on disk up into their folders", () => {
    const dirs = folderChangedDirs([
      change("a.md", "created"),
      change("docs/img/p.png", "modified"),
      change("old/gone.md", "deleted")
    ]);
    expect([...dirs].sort()).toEqual(["docs", "docs/img"]);
  });
});

describe("freshChangePath", () => {
  const before = [change("a.md", "created")];

  it("names the file that newly appears", () => {
    expect(freshChangePath(before, [...before, change("docs/b.md", "created")])).toBe("docs/b.md");
    expect(freshChangePath(before, [...before, change("c.md", "modified")])).toBe("c.md");
  });

  it("takes the last of several new files", () => {
    expect(freshChangePath([], [change("a.md", "created"), change("b.md", "created")])).toBe(
      "b.md"
    );
  });

  it("stays quiet for the first answer, an unchanged set and a mere deletion", () => {
    expect(freshChangePath(null, before)).toBeNull();
    expect(freshChangePath(before, [change("a.md", "modified")])).toBeNull();
    expect(freshChangePath(before, [...before, change("x.md", "deleted")])).toBeNull();
  });
});

describe("folderDisplayName", () => {
  it("is the last path segment, in either separator style", () => {
    expect(folderDisplayName("/Users/me/notes")).toBe("notes");
    expect(folderDisplayName("/Users/me/notes/")).toBe("notes");
    expect(folderDisplayName("C:\\Users\\me\\notes")).toBe("notes");
    expect(folderDisplayName("/")).toBe("/");
  });
});
