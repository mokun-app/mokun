import { describe, expect, it } from "vitest";
import {
  canPromoteLibraryEntry,
  chatForEntry,
  filterLibrary,
  libraryCategory,
  groupLibraryByChat,
  libraryChatTitles,
  libraryFilters,
  libraryOpenPlan,
  libraryOriginLine,
  projectFilesCounts,
  libraryTileEntry,
  libraryTop,
  readProjectArtifacts,
  type LibraryEntry
} from "./library-model.js";

const base = { absolutePath: "/p/x", size: 10, modifiedAt: 1, projectId: "p1" };
const report: LibraryEntry = {
  ...base,
  path: "artifacts/report.docx",
  area: "session",
  sessionId: "s1",
  sessionTitle: "Quarterly plan"
};
const board: LibraryEntry = {
  ...base,
  path: "artifacts/kpi.html",
  area: "session",
  sessionId: "s2",
  specKind: "dashboard"
};
const kept: LibraryEntry = { ...base, path: "library/deck/deck.pptx", area: "library" };

describe("library model", () => {
  it("reads the runtime listing and drops malformed rows", () => {
    const listing = readProjectArtifacts({
      success: true,
      scope: "all",
      truncated: true,
      projects: [{ id: "p1", name: "Alpha", libraryRoot: "/p/library" }, { id: 3 }],
      entries: [report, { ...report, area: "elsewhere" }, { path: "x" }, kept]
    });
    expect(listing).toEqual({
      scope: "all",
      truncated: true,
      projects: [{ id: "p1", name: "Alpha", libraryRoot: "/p/library" }],
      entries: [report, kept]
    });
    expect(readProjectArtifacts({ success: false, error: "nope" })).toBeNull();
  });

  it("keeps the runtime's Open in Design fact on a row", () => {
    const listing = readProjectArtifacts({
      success: true,
      entries: [
        { ...report, canOpenInDesign: true },
        { ...board, canOpenInDesign: "yes" }
      ]
    });
    expect(listing?.entries.map((entry) => entry.canOpenInDesign)).toEqual([true, undefined]);
  });

  it("maps kinds onto the shared categories", () => {
    const cat = (path: string, specKind?: "dashboard" | "whiteboard") =>
      libraryCategory({ path, ...(specKind ? { specKind } : {}) });
    expect(cat("a.html", "dashboard")).toBe("dashboards");
    expect(cat("a.html", "whiteboard")).toBe("webPages");
    expect(cat("a.html")).toBe("webPages");
    expect(cat("a.png")).toBe("images");
    expect(cat("a.pptx")).toBe("presentations");
    expect(cat("a.xlsx")).toBe("spreadsheets");
    expect(cat("a.docx")).toBe("documents");
    expect(cat("a.pdf")).toBe("documents");
    expect(cat("a.md")).toBe("documents");
    expect(cat("a.py")).toBe("other");
    expect(cat("a.zip")).toBe("other");
  });

  it("offers All plus the categories that have entries, in chip order", () => {
    expect(libraryFilters([kept, report, board])).toEqual([
      "all",
      "documents",
      "presentations",
      "dashboards"
    ]);
    expect(libraryFilters([{ ...base, path: "a.zip", area: "session" }])).toEqual(["all"]);
  });

  it("filters by chip and searches name, chat title and project name", () => {
    const projects = [{ id: "p1", name: "Ärger Projekt", libraryRoot: "" }];
    const entries = [report, board, kept];
    expect(filterLibrary(entries, "dashboards", "")).toEqual([board]);
    expect(filterLibrary(entries, "all", "QUARTERLY")).toEqual([report]);
    expect(filterLibrary(entries, "all", "deck")).toEqual([kept]);
    expect(filterLibrary(entries, "all", "ärger", projects)).toEqual(entries);
    expect(filterLibrary(entries, "documents", "kpi")).toEqual([]);
  });

  it("words where a file came from, without guessing", () => {
    const titles = libraryChatTitles([report, board, kept]);
    expect(libraryOriginLine(report, titles)).toBe("From “Quarterly plan”");
    expect(libraryOriginLine(board, titles)).toBe("From “Untitled chat”");
    expect(libraryOriginLine(kept, titles)).toBeNull();
    expect(libraryOriginLine({ ...kept, origin: { kind: "user" } }, titles)).toBe("Added by you");
    expect(
      libraryOriginLine({ ...kept, origin: { kind: "automation", name: "Weekly digest" } }, titles)
    ).toBe("From automation “Weekly digest”");
    expect(
      libraryOriginLine(
        { ...kept, origin: { kind: "design", designProjectId: "d1", designName: "Pitch Deck" } },
        titles
      )
    ).toBe("From design “Pitch Deck”");
    // A kept file names the chat that kept it.
    expect(libraryOriginLine({ ...kept, origin: { kind: "chat", sessionId: "s1" } }, titles)).toBe(
      "From “Quarterly plan”"
    );
  });

  it("reads origin, keptFrom and the In context fact; documents are a third area", () => {
    const listing = readProjectArtifacts({
      success: true,
      entries: [
        {
          ...kept,
          origin: { kind: "chat", sessionId: "s1" },
          keptFrom: "artifacts/deck",
          inContext: true
        },
        { ...kept, path: "documents/a.pdf", area: "document", origin: { kind: "user" } },
        { ...kept, path: "library/x/y.md", origin: { kind: "from-the-future" }, inContext: "yes" }
      ]
    });
    const [first, document, unknown] = listing?.entries ?? [];
    expect(first).toMatchObject({
      origin: { kind: "chat" },
      keptFrom: "artifacts/deck",
      inContext: true
    });
    expect(document?.area).toBe("document");
    expect(unknown?.origin).toBeUndefined();
    expect(unknown?.inContext).toBeUndefined();
    expect(
      libraryOpenPlan(document!, [document!], { displayedSessionId: "s1", activeProjectId: "p1" })
    ).toEqual({
      kind: "system"
    });
  });

  it("filters by kind and counts them", () => {
    const inContext = { ...kept, path: "library/n/n.md", inContext: true as const };
    const all = [report, board, kept, inContext];
    expect(projectFilesCounts(all)).toEqual({ all: 4, kept: 2, inContext: 1, fromChats: 2 });
    expect(filterLibrary(all, "all", "", [], "kept")).toEqual([kept, inContext]);
    expect(filterLibrary(all, "all", "", [], "inContext")).toEqual([inContext]);
    expect(filterLibrary(all, "all", "", [], "fromChats")).toEqual([report, board]);
  });

  it("groups by the chat a file belongs to, newest group first, the rest last", () => {
    const keptFromS2 = {
      ...kept,
      modifiedAt: 50,
      origin: { kind: "chat" as const, sessionId: "s2" }
    };
    const user = {
      ...kept,
      path: "library/u/u.md",
      modifiedAt: 99,
      origin: { kind: "user" as const }
    };
    const groups = groupLibraryByChat(
      [{ ...report, modifiedAt: 10 }, board, keptFromS2, user],
      new Map([["s1", "Quarterly plan"]])
    );
    expect(groups.map((group) => [group.title, group.entries.length])).toEqual([
      ["Not from a chat", 1],
      ["Untitled chat", 2],
      ["Quarterly plan", 1]
    ]);
  });

  it("names the design a hand-off copy came from", () => {
    const handedOff = readProjectArtifacts({
      success: true,
      projects: [],
      entries: [
        {
          ...kept,
          origin: { kind: "design", designProjectId: "d1", designName: "Pitch Deck" },
          handedOffFrom: { designProjectId: "d1", designName: "Pitch Deck", folderName: "Brand X" }
        },
        // Provenance only belongs to library copies.
        { ...report, handedOffFrom: { designProjectId: "d1", designName: "Pitch Deck" } }
      ]
    });
    const [copy, session] = handedOff?.entries ?? [];
    expect(libraryOriginLine(copy!, new Map())).toBe("From design “Pitch Deck”");
    expect(libraryTileEntry(copy!).handedOffFrom?.designName).toBe("Pitch Deck");
    expect(session?.handedOffFrom).toBeUndefined();
  });

  it("removes library tops and promotes only session deliverables", () => {
    expect(libraryTop("library/deck/deck.pptx")).toEqual({ top: "deck", ref: "library/deck" });
    expect(libraryTop("artifacts/a.md")).toBeNull();
    expect(canPromoteLibraryEntry(report)).toBe(true);
    expect(canPromoteLibraryEntry({ ...report, path: "skill_output/x.md" })).toBe(true);
    expect(canPromoteLibraryEntry({ ...report, path: "uploads/x.md" })).toBe(false);
    expect(canPromoteLibraryEntry(kept)).toBe(false);
  });

  it("addresses library entries through a chat of their project", () => {
    const here = { displayedSessionId: "s9", activeProjectId: "p1" };
    expect(chatForEntry(kept, [kept, board], here)).toBe("s2");
    expect(chatForEntry(kept, [kept], here)).toBe("s9");
    expect(chatForEntry({ ...kept, projectId: "p2" }, [kept, board], here)).toBeNull();
    expect(chatForEntry({ ...kept, sessionId: "s4" }, [], here)).toBe("s4");
  });

  it("opens beside the displayed chat, in the owning chat, or with the system opener", () => {
    const context = { displayedSessionId: "s1", activeProjectId: "p1" };
    const entries = [report, board, kept];
    expect(libraryOpenPlan(report, entries, context)).toEqual({ kind: "canvas" });
    expect(libraryOpenPlan(kept, entries, context)).toEqual({ kind: "canvas" });
    expect(libraryOpenPlan(board, entries, context)).toEqual({
      kind: "chat",
      sessionId: "s2",
      projectId: "p1"
    });
    const elsewhere = { ...board, projectId: "p2" };
    expect(libraryOpenPlan(elsewhere, [elsewhere], context)).toEqual({
      kind: "chat",
      sessionId: "s2",
      projectId: "p2"
    });
    expect(libraryOpenPlan({ ...kept, projectId: "p2" }, [], context)).toEqual({
      kind: "system"
    });
    expect(libraryOpenPlan({ ...report, path: "artifacts/a.zip" }, entries, context)).toEqual({
      kind: "system"
    });
  });

  it("feeds the inspector tile", () => {
    expect(libraryTileEntry({ ...report, promoted: true })).toMatchObject({
      path: "artifacts/report.docx",
      displayName: "report.docx",
      absolutePath: "/p/x",
      promoted: true
    });
    expect(libraryTileEntry({ ...report, canOpenInDesign: true }).canOpenInDesign).toBe(true);
    expect(libraryTileEntry(report).canOpenInDesign).toBeUndefined();
  });
});
