import { describe, expect, it } from "vitest";
import {
  artifactRouteRef,
  chatFileRef,
  chatFilesForSession,
  chatFilesListed,
  isChatFileRef,
  mergeArtifactCatalog,
  readChatFilesListing,
  sameCatalog,
  transcriptArtifacts,
  uploadArtifacts,
  type ChatFileRoots
} from "./artifact-catalog.js";
import {
  artifactCategory,
  artifactDiskPath,
  canPromoteArtifact,
  isLibraryArtifact,
  generatedArtifactPaths,
  sessionArtifacts
} from "./artifact-scopes.js";

const listing = [
  { path: "artifacts/report.html", size: 1200, modifiedAt: 300 },
  { path: "artifacts/notes.md", size: 100, modifiedAt: 200 },
  { path: "skill_output/data.csv", size: 50, modifiedAt: 100 }
];

const roots: ChatFileRoots = {
  sessionRoot: "/ws/chats/s1",
  libraryRoot: "/ws/library"
};

const listChatFilesResult = {
  success: true,
  sessionRoot: "/ws/chats/s1",
  libraryRoot: "/ws/library",
  entries: [
    {
      path: "artifacts/report.html",
      area: "session",
      category: "created",
      absolutePath: "/ws/chats/s1/artifacts/report.html",
      size: 1200,
      modifiedAt: 300,
      promoted: true,
      canOpenInDesign: true
    },
    {
      path: "uploads/photo.png",
      area: "session",
      category: "uploaded",
      absolutePath: "/ws/chats/s1/uploads/photo.png",
      size: 900,
      modifiedAt: 250
    },
    {
      path: "library/report.html",
      area: "library",
      category: "library",
      absolutePath: "/ws/library/report.html",
      size: 1100,
      modifiedAt: 200,
      sourceSessionId: "s0"
    },
    { path: "library/bad.md", area: "session", size: 1, modifiedAt: 1 },
    { path: "workspace/code.ts", area: "session", size: 1, modifiedAt: 1 }
  ]
};

describe("mergeArtifactCatalog", () => {
  it("merges listing and transcript sources, sorted by display name", () => {
    const catalog = mergeArtifactCatalog(
      listing,
      [
        { path: "artifacts/report.html", source: "Dashboard tool", uploaded: false },
        { path: "artifacts/pending.md", source: "Write tool", uploaded: false }
      ],
      []
    );
    expect(catalog.map((entry) => entry.path)).toEqual([
      "skill_output/data.csv",
      "artifacts/notes.md",
      "artifacts/pending.md",
      "artifacts/report.html"
    ]);
    const report = catalog.find((entry) => entry.path === "artifacts/report.html");
    // Listing wins size/mtime; transcript contributes the source label.
    expect(report).toMatchObject({
      size: 1200,
      modifiedAt: 300,
      source: "Dashboard tool",
      origin: "generated"
    });
    const pending = catalog.find((entry) => entry.path === "artifacts/pending.md");
    expect(pending).toMatchObject({ size: 0, modifiedAt: 0, origin: "generated" });
  });

  it("rejects out-of-scope and malformed entries", () => {
    const catalog = mergeArtifactCatalog(
      [
        { path: "artifacts/ok.md", size: 1, modifiedAt: 1 },
        { path: "../escape.md", size: 1, modifiedAt: 1 },
        { path: "workspace/code.ts", size: 1, modifiedAt: 1 },
        { path: "artifacts/nonum.md", size: "big", modifiedAt: 1 },
        "nope"
      ],
      [{ path: "/abs/evil.ts", source: "x", uploaded: false }],
      [
        { path: "/uploads/photo.png", source: "Attachment", uploaded: true },
        { path: "relative/upload.png", source: "Attachment", uploaded: true }
      ]
    );
    expect(catalog.map((entry) => entry.path)).toEqual(["artifacts/ok.md", "/uploads/photo.png"]);
    expect(catalog.find((entry) => entry.path === "/uploads/photo.png")?.origin).toBe("uploaded");
  });

  it("dedupes repeat listing rows", () => {
    const catalog = mergeArtifactCatalog(
      [
        { path: "artifacts/a.md", size: 1, modifiedAt: 1 },
        { path: "artifacts/a.md", size: 2, modifiedAt: 2 }
      ],
      [],
      []
    );
    expect(catalog).toHaveLength(1);
    expect(catalog[0]?.size).toBe(1);
  });

  it("merges the session listing with uploads and the project library", () => {
    const parsed = readChatFilesListing("s1", listChatFilesResult);
    const messages = [
      { id: "u1", role: "user", attachmentPaths: ["/ws/chats/s1/uploads/photo.png"] },
      {
        id: "t1",
        role: "tool",
        toolName: "edit_file",
        presentation: { writtenFiles: ["/ws/library/report.html"] }
      }
    ];
    const catalog = mergeArtifactCatalog(
      parsed?.entries,
      transcriptArtifacts(messages, parsed?.roots ?? null),
      uploadArtifacts(messages, parsed?.roots ?? null)
    );
    expect(catalog.map((entry) => [entry.path, artifactCategory(entry)])).toEqual([
      ["uploads/photo.png", "uploaded"],
      ["artifacts/report.html", "created"],
      ["library/report.html", "library"]
    ]);
    expect(catalog[0]).toMatchObject({
      origin: "uploaded",
      source: "User upload",
      size: 900,
      absolutePath: "/ws/chats/s1/uploads/photo.png"
    });
    expect(catalog[1]).toMatchObject({
      promoted: true,
      canOpenInDesign: true,
      source: "Session deliverables"
    });
    expect(catalog[0]?.canOpenInDesign).toBeUndefined();
    expect(catalog[2]).toMatchObject({ origin: "generated", source: "edit_file", size: 1100 });
    expect(sessionArtifacts(catalog).map((entry) => entry.path)).toEqual([
      "uploads/photo.png",
      "artifacts/report.html"
    ]);
    expect(catalog[2]?.handedOffFrom).toBeUndefined();
    // Only this chat's created/skill files light the unread dot.
    expect(generatedArtifactPaths(catalog)).toEqual(["artifacts/report.html"]);
  });
});

describe("hand-off provenance", () => {
  const handedOffFrom = { designProjectId: "d1", designName: "Pitch Deck", folderName: "Brand X" };

  it("rides a library entry into the catalog and takes part in the change check", () => {
    const entry = {
      path: "library/pitch/pages/home/index.html",
      area: "library",
      absolutePath: "/ws/library/pitch/pages/home/index.html",
      size: 10,
      modifiedAt: 1,
      handedOffFrom
    };
    const [copy] = mergeArtifactCatalog([entry], [], []);
    expect(copy?.handedOffFrom).toEqual(handedOffFrom);
    const [plain] = mergeArtifactCatalog([{ ...entry, handedOffFrom: undefined }], [], []);
    expect(sameCatalog([copy!], [plain!])).toBe(false);
    expect(sameCatalog([copy!], [{ ...copy! }])).toBe(true);
  });

  it("is ignored on session files", () => {
    const [session] = mergeArtifactCatalog(
      [{ path: "artifacts/a.html", size: 1, modifiedAt: 1, handedOffFrom }],
      [],
      []
    );
    expect(session?.handedOffFrom).toBeUndefined();
  });
});

describe("working-folder deliverables (presentation.writtenFiles)", () => {
  it("lists runtime-attested folder writes as folder-origin entries and drops traversal", () => {
    const found = transcriptArtifacts(
      [
        {
          toolName: "create_document",
          presentation: {
            writtenFiles: [
              "/Users/me/Projekt/Kostenbericht (2).docx",
              "artifacts/report/x.pdf",
              "/Users/me/../etc/passwd"
            ]
          }
        }
      ],
      roots
    );
    const merged = mergeArtifactCatalog([], found, []);
    expect(merged.map((entry) => [entry.path, entry.origin])).toEqual([
      ["/Users/me/Projekt/Kostenbericht (2).docx", "folder"],
      ["artifacts/report/x.pdf", "generated"]
    ]);
  });
});

describe("transcriptArtifacts", () => {
  it("reads target paths and written files, never action lines", () => {
    const found = transcriptArtifacts([
      {
        id: "t1",
        toolName: "create_artifact",
        presentation: {
          targetPath: "artifacts/plan.md",
          writtenFiles: ["artifacts/extra.md"],
          actions: ["path: artifacts/ignored.md"]
        }
      },
      { id: "u1", role: "user", text: "hi" }
    ]);
    expect(found).toEqual([
      { path: "artifacts/plan.md", source: "create_artifact", uploaded: false },
      { path: "artifacts/extra.md", source: "create_artifact", uploaded: false }
    ]);
  });

  it("maps absolute session and library paths to refs and leaves foreign paths for the gate", () => {
    const found = transcriptArtifacts(
      [
        { id: "t1", toolName: "ws", presentation: { targetPath: "/ws/chats/s1/artifacts/a.html" } },
        { id: "t2", toolName: "ws", presentation: { writtenFiles: ["/ws/library/deck/b.pptx"] } },
        // Another chat's folder is not this session's scope.
        { id: "t3", presentation: { targetPath: "/ws/chats/s2/artifacts/c.html" } },
        { id: "t4", presentation: { targetPath: "/etc/passwd" } }
      ],
      roots
    );
    expect(found.map((entry) => entry.path)).toEqual([
      "artifacts/a.html",
      "library/deck/b.pptx",
      "/ws/chats/s2/artifacts/c.html",
      "/etc/passwd"
    ]);
    expect(found[3]?.source).toBe("Generated file");
    const catalog = mergeArtifactCatalog([], found, []);
    expect(catalog.map((entry) => entry.path)).toEqual(["artifacts/a.html", "library/deck/b.pptx"]);
  });

  it("keeps absolute paths until the listing reports the roots", () => {
    const found = transcriptArtifacts([
      { presentation: { targetPath: "/ws/chats/s1/artifacts/a.html" } }
    ]);
    expect(found.map((entry) => entry.path)).toEqual(["/ws/chats/s1/artifacts/a.html"]);
  });
});

describe("uploadArtifacts", () => {
  it("extracts image and document upload paths from user messages", () => {
    const found = uploadArtifacts([
      {
        id: "u1",
        role: "user",
        attachmentPaths: ["/ws/uploads/photo.png"],
        documentAttachments: [
          { id: "doc-1", filename: "data.csv", originalPath: "/ws/uploads/data.csv" }
        ]
      },
      { id: "a1", role: "assistant", attachmentPaths: ["/evil/assistant.png"] }
    ]);
    expect(found).toEqual([
      { path: "/ws/uploads/photo.png", source: "User upload", uploaded: true },
      { path: "/ws/uploads/data.csv", source: "data.csv", uploaded: true }
    ]);
  });

  it("maps session uploads to uploads/ refs and keeps legacy project uploads absolute", () => {
    const found = uploadArtifacts(
      [
        {
          id: "u1",
          role: "user",
          attachmentPaths: ["/ws/chats/s1/uploads/new.png", "/ws/uploads/old-chat/old.png"]
        }
      ],
      roots
    );
    expect(found.map((entry) => entry.path)).toEqual([
      "uploads/new.png",
      "/ws/uploads/old-chat/old.png"
    ]);
  });

  it("dedupes repeated upload paths and ignores non-strings", () => {
    const found = uploadArtifacts([
      {
        id: "u1",
        role: "user",
        attachmentPaths: ["/ws/uploads/a.png", "/ws/uploads/a.png", 42],
        documentAttachments: [
          { id: "d1", originalPath: "/ws/uploads/b.csv" },
          { id: "d2" },
          "not-a-record"
        ]
      }
    ]);
    expect(found.map((entry) => entry.path)).toEqual(["/ws/uploads/a.png", "/ws/uploads/b.csv"]);
  });

  it("carries the wire byte size into the uploaded scope", () => {
    const uploads = uploadArtifacts([
      {
        id: "u1",
        role: "user",
        documentAttachments: [
          {
            id: "d1",
            filename: "Umsatzanzeige_20260903.csv",
            originalPath: "/ws/uploads/Umsatzanzeige_20260903.csv",
            sourceBytes: 340_000
          }
        ]
      }
    ]);
    const catalog = mergeArtifactCatalog([], [], uploads);
    expect(catalog).toHaveLength(1);
    expect(catalog[0]).toMatchObject({
      path: "/ws/uploads/Umsatzanzeige_20260903.csv",
      displayName: "Umsatzanzeige_20260903.csv",
      size: 340_000,
      origin: "uploaded",
      source: "Umsatzanzeige_20260903.csv"
    });
  });
});

describe("chat file refs", () => {
  it("accepts the four ref roots and rejects escapes", () => {
    for (const ok of [
      "artifacts/a.html",
      "skill_output/x/y.csv",
      "uploads/photo.png",
      "library/deck/b.pptx"
    ]) {
      expect(isChatFileRef(ok), ok).toBe(true);
    }
    for (const bad of [
      "artifacts",
      "workspace/a.ts",
      "/ws/artifacts/a.html",
      "artifacts/../x",
      "artifacts//x",
      "artifacts\\x",
      "library/./x"
    ]) {
      expect(isChatFileRef(bad), bad).toBe(false);
    }
  });

  it("spells an absolute path as an @fs route ref and leaves chat refs alone", () => {
    expect(artifactRouteRef("/Users/me/notes/plan.md")).toBe("@fs/Users/me/notes/plan.md");
    expect(artifactRouteRef("C:\\Users\\me\\plan.md")).toBe("@fs/C:/Users/me/plan.md");
    expect(artifactRouteRef("D:/x/a.html")).toBe("@fs/D:/x/a.html");
    expect(artifactRouteRef("artifacts/a.html")).toBe("artifacts/a.html");
    expect(artifactRouteRef("library/deck/index.html")).toBe("library/deck/index.html");
    // Traversal is not a path the route may be asked for.
    expect(artifactRouteRef("/Users/me/../etc/passwd")).toBe("/Users/me/../etc/passwd");
  });

  it("maps Windows roots case-insensitively and with either separator", () => {
    const win: ChatFileRoots = {
      sessionRoot: "C:\\Data\\Proj\\chats\\s1",
      libraryRoot: "C:\\Data\\Proj\\library\\"
    };
    expect(chatFileRef("c:\\data\\proj\\chats\\s1\\artifacts\\a.html", win)).toBe(
      "artifacts/a.html"
    );
    expect(chatFileRef("C:/Data/Proj/library/b.md", win)).toBe("library/b.md");
    expect(chatFileRef("C:\\Data\\Proj\\chats\\s10\\artifacts\\a.html", win)).toBe(
      "C:\\Data\\Proj\\chats\\s10\\artifacts\\a.html"
    );
  });

  it("resolves the on-disk path and promotability per entry", () => {
    const base = { displayName: "x", size: 0, modifiedAt: 0, source: "t" };
    expect(
      artifactDiskPath({ path: "artifacts/a.md", absolutePath: "/ws/chats/s1/artifacts/a.md" })
    ).toBe("/ws/chats/s1/artifacts/a.md");
    expect(artifactDiskPath({ path: "artifacts/a.md" })).toBeNull();
    expect(artifactDiskPath({ path: "/ws/uploads/a.png" })).toBe("/ws/uploads/a.png");
    expect(canPromoteArtifact({ ...base, path: "artifacts/a.md", origin: "generated" })).toBe(true);
    expect(canPromoteArtifact({ ...base, path: "skill_output/b.csv", origin: "generated" })).toBe(
      true
    );
    expect(canPromoteArtifact({ ...base, path: "library/a.md", origin: "generated" })).toBe(false);
    expect(canPromoteArtifact({ ...base, path: "uploads/a.png", origin: "uploaded" })).toBe(false);
    expect(canPromoteArtifact({ ...base, path: "/Users/me/x.docx", origin: "folder" })).toBe(false);
  });

  it("groups by the listing's category, not by the ref", () => {
    const entry = (path: string, category: string, extra: Record<string, unknown> = {}) => ({
      path,
      category,
      size: 1,
      modifiedAt: 1,
      ...extra
    });
    const catalog = mergeArtifactCatalog(
      [
        entry("artifacts/a.md", "created"),
        entry("skill_output/b.csv", "skill"),
        entry("uploads/c.png", "uploaded"),
        entry("library/d.md", "library"),
        entry("library/e.md", "created", { promoted: true, keptFrom: "artifacts/e.md" })
      ],
      [{ path: "artifacts/e.md", source: "Write tool", uploaded: false }],
      []
    );
    expect(catalog.map((item) => [item.path, artifactCategory(item)])).toEqual([
      ["artifacts/a.md", "created"],
      ["skill_output/b.csv", "skills"],
      ["uploads/c.png", "uploaded"],
      ["library/d.md", "library"],
      ["library/e.md", "created"]
    ]);
    // The kept file keeps its group but lives in the library: nothing left to promote.
    const kept = catalog[4]!;
    expect(kept.source).toBe("Write tool");
    expect(canPromoteArtifact(kept)).toBe(false);
    expect(isLibraryArtifact(kept)).toBe(true);
  });

  it("treats a file only the transcript or an upload names as this chat's own", () => {
    expect(artifactCategory({ origin: "generated" })).toBe("created");
    expect(artifactCategory({ origin: "folder" })).toBe("created");
    expect(artifactCategory({ origin: "uploaded" })).toBe("uploaded");
  });
});

describe("chat files listing", () => {
  it("parses the listing and drops entries outside their area", () => {
    const parsed = readChatFilesListing("s1", listChatFilesResult);
    expect(parsed?.roots).toEqual(roots);
    expect(parsed?.entries.map((entry) => [entry.path, entry.area])).toEqual([
      ["artifacts/report.html", "session"],
      ["uploads/photo.png", "session"],
      ["library/report.html", "library"]
    ]);
    expect(readChatFilesListing("s1", { success: false, error: "nope" })).toBeNull();
    expect(readChatFilesListing("s1", { ...listChatFilesResult, sessionRoot: "rel" })).toBeNull();
  });

  it("never lands a stale session's response and keeps the last good listing on failure", () => {
    const first = chatFilesListed(null, "s1", "s1", listChatFilesResult);
    expect(first?.sessionId).toBe("s1");
    // Identical content keeps the reference (no recatalog churn).
    expect(chatFilesListed(first, "s1", "s1", listChatFilesResult)).toBe(first);
    // The user switched to s2 before s1's answer arrived.
    expect(chatFilesListed(first, "s1", "s2", { ...listChatFilesResult, entries: [] })).toBe(first);
    expect(chatFilesForSession(first, "s2")).toBeNull();
    expect(chatFilesForSession(first, "s1")).toBe(first);
    // A failure keeps s1's listing; a first failure for s2 settles empty.
    expect(chatFilesListed(first, "s1", "s1", { success: false })).toBe(first);
    expect(chatFilesListed(first, "s2", "s2", { success: false })).toEqual({
      sessionId: "s2",
      roots: null,
      entries: []
    });
  });
});
