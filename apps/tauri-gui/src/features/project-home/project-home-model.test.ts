import { describe, expect, it } from "vitest";
import {
  INSTRUCTION_PREVIEW_LIMIT,
  abbreviateHome,
  glanceHasContext,
  instructionExcerpt,
  instructionGlanceText,
  type ProjectGlance
} from "./project-home-model.js";

describe("abbreviateHome", () => {
  it("writes a POSIX home as ~", () => {
    expect(abbreviateHome("/Users/ada/garden", "/Users/ada")).toBe("~/garden");
    expect(abbreviateHome("/Users/ada", "/Users/ada/")).toBe("~");
  });

  it("does not take a sibling folder for the home", () => {
    expect(abbreviateHome("/Users/ada/garden", "/Users/a")).toBe("/Users/ada/garden");
  });

  it("matches a Windows home whatever its case or separators and keeps the remainder's", () => {
    expect(abbreviateHome("c:\\users\\Ada\\garden\\beds", "C:\\Users\\ada")).toBe(
      "~\\garden\\beds"
    );
    expect(abbreviateHome("C:/Users/ada/garden", "C:\\Users\\ada")).toBe("~/garden");
    expect(abbreviateHome("\\\\?\\C:\\Users\\ada\\garden", "C:\\Users\\ada")).toBe("~\\garden");
  });
});

describe("instruction text", () => {
  it("cuts a long file and says so", () => {
    const excerpt = instructionExcerpt("x".repeat(INSTRUCTION_PREVIEW_LIMIT + 10));
    expect(excerpt.isCut).toBe(true);
    expect(excerpt.text).toHaveLength(INSTRUCTION_PREVIEW_LIMIT);
    expect(instructionExcerpt("short")).toEqual({ text: "short", isCut: false });
  });

  it("keeps a surrogate pair whole", () => {
    const text = `${"x".repeat(INSTRUCTION_PREVIEW_LIMIT - 1)}😀tail`;
    expect(instructionExcerpt(text).text).toBe("x".repeat(INSTRUCTION_PREVIEW_LIMIT - 1));
  });

  it("gives the glance the first five lines, and nothing for a blank file", () => {
    expect(instructionGlanceText("1\n2\n3\n4\n5\n6\n7")).toBe("1\n2\n3\n4\n5");
    expect(instructionGlanceText("  \n")).toBeNull();
  });
});

describe("glanceHasContext", () => {
  const empty: ProjectGlance = {
    instructionPreview: null,
    contextFileCount: 0,
    readOnlyPathCount: 0,
    workingFolderPath: null,
    memoryCount: null,
    indexFileCount: null,
    gap: null,
    fileCount: 0,
    recentFiles: []
  };

  it("leaves the card out when nothing is set and nothing is suggested", () => {
    expect(glanceHasContext({ ...empty, memoryCount: 0, linkedFolderCount: 0 })).toBe(false);
  });

  it("keeps it for a fact, a switched-off index or a suggestion", () => {
    expect(glanceHasContext({ ...empty, memoryCount: 3 })).toBe(true);
    expect(glanceHasContext({ ...empty, indexOff: true })).toBe(true);
    expect(glanceHasContext({ ...empty, gap: "readOnlyFolder" })).toBe(true);
  });
});
