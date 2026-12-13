import { describe, expect, it } from "vitest";
import { findAppendStructureErrors, findPlacementErrors } from "./structure-prologue.js";

describe("css prologue placement", () => {
  it("accepts @import after a bodiless @layer statement", () => {
    const css = [
      '@charset "utf-8";',
      "@layer reset, base, components;",
      '@import url("theme.css");',
      "body { margin: 0; }"
    ].join("\n");
    expect(findPlacementErrors("static/app.css", css)).toEqual([]);
  });

  it("still flags @import after a rule, once, with a count", () => {
    const rules = Array.from(
      { length: 5 },
      (_, i) => `.a${i} { color: red; }\n@import "x${i}.css";`
    );
    const issues = findPlacementErrors("static/app.css", ["@layer a, b;", ...rules].join("\n"));
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(
      /Line 3: an import directive appears after body code\. \(5 lines, first at line 3\)/
    );
  });

  it("reports a single hit without a count", () => {
    const issues = findPlacementErrors("a.css", ".a { color: red; }\n@import 'x.css';");
    expect(issues).toEqual(["Line 2: an import directive appears after body code."]);
  });

  it("collapses repeated appended prologue lines", () => {
    const issues = findAppendStructureErrors("util.py", "import os\nimport sys\nimport re\n");
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("3 lines, first at line 1");
  });
});
