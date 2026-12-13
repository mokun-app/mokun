import { describe, expect, it } from "vitest";
import type { LibraryEntry, LibraryProject } from "./library-model.js";
import { libraryInProject, libraryProjectChips } from "./library-projects.js";

const entry = (projectId: string, name: string): LibraryEntry => ({
  path: `artifacts/${name}`,
  area: "session",
  absolutePath: `/x/${name}`,
  size: 1,
  modifiedAt: 1,
  projectId
});
const projects: LibraryProject[] = [
  { id: "a", name: "Alpha", libraryRoot: "" },
  { id: "b", name: "Beta", libraryRoot: "" },
  { id: "c", name: "Gamma", libraryRoot: "" }
];
const entries = [entry("c", "x.md"), entry("a", "y.md"), entry("a", "z.md")];

describe("libraryProjectChips", () => {
  it("lists the projects with files in the listing's order, with their counts", () => {
    expect(libraryProjectChips(entries, projects, null)).toEqual([
      { id: "a", name: "Alpha", count: 2 },
      { id: "c", name: "Gamma", count: 1 }
    ]);
  });

  it("is empty while fewer than two projects have files and nothing is selected", () => {
    expect(libraryProjectChips([entry("a", "y.md")], projects, null)).toEqual([]);
    expect(libraryProjectChips([], projects, null)).toEqual([]);
  });

  it("keeps the selected project even at 0 files, so it can be cleared", () => {
    expect(libraryProjectChips([entry("a", "y.md")], projects, "b")).toEqual([
      { id: "a", name: "Alpha", count: 1 },
      { id: "b", name: "Beta", count: 0 }
    ]);
  });
});

describe("libraryInProject", () => {
  it("narrows to one project, or keeps all", () => {
    expect(libraryInProject(entries, "a")).toHaveLength(2);
    expect(libraryInProject(entries, null)).toHaveLength(3);
  });
});
