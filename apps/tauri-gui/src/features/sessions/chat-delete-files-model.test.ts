import { describe, expect, it } from "vitest";
import { chatDeleteFiles, chatFileUnit } from "./chat-delete-files-model.js";

const entry = (path: string, area: "session" | "library", sourceSessionId?: string) => ({
  path,
  area,
  absolutePath: `/p/${path}`,
  size: 1,
  modifiedAt: 1,
  ...(sourceSessionId ? { sourceSessionId } : {})
});

describe("the files of a chat about to be deleted", () => {
  it("treats a folder of an artifact as one file and a loose page as itself", () => {
    expect(chatFileUnit("artifacts/plan/index.html")).toBe("artifacts/plan");
    expect(chatFileUnit("artifacts/plan/img/a.png")).toBe("artifacts/plan");
    expect(chatFileUnit("artifacts/page.html")).toBe("artifacts/page.html");
  });

  it("lists the chat's own files and what it kept, never another chat's kept files", () => {
    const files = chatDeleteFiles(
      {
        success: true,
        entries: [
          entry("artifacts/plan/index.html", "session"),
          entry("artifacts/plan/style.css", "session"),
          entry("uploads/notes.txt", "session"),
          entry("library/deck/deck.pptx", "library", "s1"),
          entry("library/other/other.md", "library", "s2")
        ]
      },
      "s1"
    );
    expect(files).toEqual([
      {
        id: "artifacts/plan",
        name: "plan",
        ref: "artifacts/plan/index.html",
        kept: false,
        canKeep: true
      },
      {
        id: "uploads/notes.txt",
        name: "notes.txt",
        ref: "uploads/notes.txt",
        kept: false,
        canKeep: false
      },
      {
        id: "library/deck",
        name: "deck",
        ref: "library/deck/deck.pptx",
        kept: true,
        canKeep: false
      }
    ]);
  });

  it("is null when the runtime could not list them, so the plain confirmation stays", () => {
    expect(chatDeleteFiles({ success: false, error: "gone" }, "s1")).toBeNull();
    expect(chatDeleteFiles(undefined, "s1")).toBeNull();
  });
});
