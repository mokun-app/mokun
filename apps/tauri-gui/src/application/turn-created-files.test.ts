import { describe, expect, it } from "vitest";
import type { ArtifactEntry, ChatFileRoots } from "./artifact-catalog.js";
import { readTurnPresentation } from "../domain/presentation-turn.js";
import { turnCreatedFiles } from "./turn-created-files.js";
import type { TurnDeliverableFileView } from "../domain/presentation-turn.js";

const roots: ChatFileRoots = {
  sessionRoot: "/data/p/chats/s1",
  libraryRoot: "/data/p/library"
};

function listed(path: string): ArtifactEntry {
  return {
    path,
    displayName: path.split("/").pop() ?? path,
    size: 10,
    modifiedAt: 1,
    origin: "generated",
    source: "Session deliverables",
    absolutePath: `/data/p/chats/s1/${path}`
  };
}

const deliverables: TurnDeliverableFileView[] = [
  {
    path: "/data/p/chats/s1/skill_output/onepager.html",
    displayName: "onepager.html",
    kind: "html"
  },
  { path: "artifacts/report.pdf", displayName: "report.pdf", kind: "pdf" },
  { path: "/Users/me/Desktop/out.docx", displayName: "out.docx", kind: "document" }
];
const artifacts = [listed("skill_output/onepager.html"), listed("artifacts/report.pdf")];

describe("turnCreatedFiles", () => {
  it("places the runtime's list: chat files from the listing, working-folder files as attested", () => {
    expect(turnCreatedFiles(deliverables, artifacts, roots)).toEqual([
      {
        path: "skill_output/onepager.html",
        displayName: "onepager.html",
        kind: "html",
        diskPath: "/data/p/chats/s1/skill_output/onepager.html",
        inUserFolder: false
      },
      {
        path: "/Users/me/Desktop/out.docx",
        displayName: "out.docx",
        kind: "document",
        diskPath: "/Users/me/Desktop/out.docx",
        inUserFolder: true
      },
      {
        path: "artifacts/report.pdf",
        displayName: "report.pdf",
        kind: "pdf",
        diskPath: "/data/p/chats/s1/artifacts/report.pdf",
        inUserFolder: false
      }
    ]);
  });

  it("waits for the listing before showing a chat file", () => {
    const later: TurnDeliverableFileView[] = [
      { path: "artifacts/later.html", displayName: "later.html", kind: "html" }
    ];
    expect(turnCreatedFiles(later, artifacts, roots)).toEqual([]);
    expect(
      turnCreatedFiles(later, [...artifacts, listed("artifacts/later.html")], roots).map(
        (file) => file.path
      )
    ).toEqual(["artifacts/later.html"]);
  });

  it("has no cards for a row without a list", () => {
    expect(turnCreatedFiles(undefined, artifacts, roots)).toEqual([]);
  });

  it("carries the listing's Open in Design fact, never deriving it from the path", () => {
    const offered = { ...listed("artifacts/report.pdf"), canOpenInDesign: true as const };
    const html = listed("skill_output/onepager.html");
    const files = turnCreatedFiles(deliverables, [html, offered], roots);
    expect(files.find((file) => file.path === "artifacts/report.pdf")?.canOpenInDesign).toBe(true);
    expect(files.find((file) => file.path === html.path)?.canOpenInDesign).toBeUndefined();
  });
});

describe("turn presentation deliverable files", () => {
  it("reads the wire list and drops a malformed entry on its own", () => {
    const turn = readTurnPresentation({
      turnId: "t1",
      startedAt: 1,
      steps: [],
      deliverableFiles: [
        { path: "artifacts/report.pdf", displayName: "report.pdf", kind: "pdf" },
        { path: "artifacts/x.rs", displayName: "x.rs", kind: "code" },
        { path: 3 }
      ]
    });
    expect(turn?.deliverableFiles).toEqual([
      { path: "artifacts/report.pdf", displayName: "report.pdf", kind: "pdf" }
    ]);
  });
});
