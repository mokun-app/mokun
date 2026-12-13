import { describe, expect, it } from "vitest";
import {
  addReadOnlyPath,
  documentDisplayName,
  readProjectDocuments,
  readReadOnlyPaths,
  removeProjectDocument,
  removeReadOnlyPath
} from "./project-assets.js";

describe("project-assets readers", () => {
  it("reads read-only paths and documents, dropping malformed rows", () => {
    const paths = readReadOnlyPaths([
      { path: "/data/docs", label: "Docs", isDirectory: true },
      { path: "" },
      "nope"
    ]);
    expect(paths).toEqual([{ path: "/data/docs", label: "Docs", isDirectory: true }]);

    const documents = readProjectDocuments([
      { storedPath: "documents/a.txt", name: "a.txt", sizeBytes: 12 },
      { name: "no stored path" }
    ]);
    expect(documents).toEqual([{ storedPath: "documents/a.txt", name: "a.txt", sizeBytes: 12 }]);
    expect(readReadOnlyPaths(null)).toEqual([]);
    expect(readProjectDocuments(undefined)).toEqual([]);
  });

  it("adds without duplicating and removes by path", () => {
    const first = addReadOnlyPath([], { path: "/a", label: "A" });
    const twice = addReadOnlyPath(first, { path: "/a", label: "again" });
    expect(twice).toHaveLength(1);
    expect(removeReadOnlyPath(twice, "/a")).toEqual([]);
  });

  it("removes documents and derives a display name", () => {
    const docs = [{ storedPath: "documents/report.pdf" }];
    expect(removeProjectDocument(docs, "documents/report.pdf")).toEqual([]);
    expect(documentDisplayName({ storedPath: "documents/report.pdf" })).toBe("report.pdf");
    expect(documentDisplayName({ storedPath: "x", name: "Named" })).toBe("Named");
  });
});
