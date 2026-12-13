import { describe, expect, it } from "vitest";
import {
  activeFileMention,
  applyFileMention,
  fileReferenceToken,
  splitMentionPath
} from "./file-mention.js";

describe("activeFileMention", () => {
  it("opens on a word-start # and reads the query up to the caret", () => {
    expect(activeFileMention("#", 1)).toEqual({ start: 0, trigger: "#", query: "" });
    expect(activeFileMention("look at #src/ap", 15)).toEqual({
      start: 8,
      trigger: "#",
      query: "src/ap"
    });
    expect(activeFileMention("look at #src/app more", 12)).toEqual({
      start: 8,
      trigger: "#",
      query: "src"
    });
  });

  it("closes on whitespace and ignores mid-word hashes", () => {
    expect(activeFileMention("#src done", 9)).toBeNull();
    expect(activeFileMention("C#", 2)).toBeNull();
    expect(activeFileMention("issue#12", 8)).toBeNull();
    expect(activeFileMention("line\n#rea", 9)).toEqual({ start: 5, trigger: "#", query: "rea" });
    expect(activeFileMention("no hash", 7)).toBeNull();
  });

  it("clamps an out-of-range caret", () => {
    expect(activeFileMention("#a", 99)).toEqual({ start: 0, trigger: "#", query: "a" });
    expect(activeFileMention("#a", -3)).toBeNull();
  });
});

describe("activeFileMention with @", () => {
  it("opens on a word-start @ like #", () => {
    expect(activeFileMention("look at @src/ap", 15)).toEqual({
      start: 8,
      trigger: "@",
      query: "src/ap"
    });
    expect(activeFileMention("@", 1)).toEqual({ start: 0, trigger: "@", query: "" });
  });

  it("ignores an @ inside a word, such as an e-mail address", () => {
    expect(activeFileMention("write to mia@example.org", 24)).toBeNull();
  });

  it("leaves the draft's leading @ to the agent palette when it completes a handle", () => {
    expect(activeFileMention("@dai", 4, { leadingAtIsAgent: true })).toBeNull();
    // An @ later in the draft is still a file, and # is never an agent.
    expect(activeFileMention("@daily read @re", 15, { leadingAtIsAgent: true })).toEqual({
      start: 12,
      trigger: "@",
      query: "re"
    });
    expect(activeFileMention("#re", 3, { leadingAtIsAgent: true })).not.toBeNull();
  });

  it("is accepted as the canonical # reference", () => {
    const text = "fix @comp please";
    const token = activeFileMention(text, 9)!;
    expect(applyFileMention(text, token, "src/Composer.tsx").text).toBe(
      "fix #src/Composer.tsx please"
    );
  });
});

describe("applyFileMention", () => {
  it("replaces the token through the next separator with the path and a space", () => {
    const text = "fix #comp please";
    const token = activeFileMention(text, 7)!;
    expect(applyFileMention(text, token, "src/Composer.tsx")).toEqual({
      text: "fix #src/Composer.tsx please",
      caret: 22
    });
  });

  it("appends a trailing space at the end of the draft", () => {
    const token = activeFileMention("#re", 3)!;
    expect(applyFileMention("#re", token, "README.md")).toEqual({
      text: "#README.md ",
      caret: 11
    });
  });
});

describe("fileReferenceToken", () => {
  it("quotes a path with whitespace and leaves other paths plain", () => {
    expect(fileReferenceToken("src/app.ts")).toBe("#src/app.ts");
    expect(fileReferenceToken("Kunden/Nordlicht GmbH/Angebot.docx")).toBe(
      '#"Kunden/Nordlicht GmbH/Angebot.docx"'
    );
  });

  it("keeps a path that cannot be quoted in the plain form", () => {
    expect(fileReferenceToken('odd "name" here.md')).toBe('#odd "name" here.md');
    expect(fileReferenceToken("a\nb")).toBe("#a\nb");
  });

  it("is what the popup inserts for a path with whitespace", () => {
    const token = activeFileMention("see #ang", 8)!;
    expect(applyFileMention("see #ang", token, "Kunden/Angebot neu.docx")).toEqual({
      text: 'see #"Kunden/Angebot neu.docx" ',
      caret: 31
    });
  });
});

describe("splitMentionPath", () => {
  it("splits parent and file name", () => {
    expect(splitMentionPath("src/app/App.tsx")).toEqual({ parent: "src/app/", name: "App.tsx" });
    expect(splitMentionPath("README.md")).toEqual({ parent: "", name: "README.md" });
  });
});
