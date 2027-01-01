import { describe, expect, it } from "vitest";
import { highlightSnippet } from "../editor/editor-highlight.js";
import { languageOfPath, runsByLine } from "./use-diff-syntax.js";

describe("runsByLine", () => {
  it("keeps every line's text and a color that spans lines", async () => {
    const source = "/* one\ntwo */\n\nreturn 1;";
    const lines = runsByLine((await highlightSnippet(source, "ts", "light"))!);
    expect(lines.map((runs) => runs.map((run) => run.text).join(""))).toEqual(source.split("\n"));
    expect(lines[1]![0]!.color).toBe(lines[0]![0]!.color);
    expect(lines[3]![0]!.color).not.toBe(lines[0]![0]!.color);
  });
});

describe("languageOfPath", () => {
  it.each([
    ["src/app.test.ts", "ts"],
    ["deploy/Dockerfile", "Dockerfile"],
    [".gitignore", ".gitignore"]
  ])("%s", (path, language) => {
    expect(languageOfPath(path)).toBe(language);
  });
});
