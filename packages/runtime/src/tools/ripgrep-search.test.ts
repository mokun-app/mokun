import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { countSearchMatchLines } from "../agent/presentation/result-evidence.js";
import { rgGlob, rgSearch } from "./ripgrep.js";
import { describeRgFailure } from "./ripgrep-output.js";
import { makeTempDirSync } from "@mokun/core/test-support";

let root = "";

beforeEach(() => {
  root = makeTempDirSync("mokun-rg-");
  mkdirSync(path.join(root, "src"), { recursive: true });
  writeFileSync(
    path.join(root, "src", "alpha.ts"),
    ["const before = 1;", "export const TurnStep = loadTurnStep();", "const after = 2;"].join("\n")
  );
  writeFileSync(
    path.join(root, "src", "beta.ts"),
    ["// turnstep in lowercase prose", "export const other = 1;"].join("\n")
  );
  writeFileSync(path.join(root, "src", "alpha.test.ts"), "expect(TurnStep).toBeDefined();\n");
  writeFileSync(path.join(root, "notes.md"), "TurnStep is documented here.\n");
  writeFileSync(path.join(root, "src", "regexy.ts"), "const value = config.get(name);\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("rgSearch content mode", () => {
  // The regression this rewrite exists for: the old flag set combined `-l`
  // with `-C2`, so the tool returned a bare file list while its schema
  // promised "matching lines with context".
  it("returns matching lines with line numbers, not just file paths", async () => {
    const out = await rgSearch(root, "loadTurnStep");
    expect(out).toContain("loadTurnStep");
    expect(out).toMatch(/alpha\.ts[-:]\d+[-:]/);
  });

  it("includes surrounding context lines", async () => {
    const out = await rgSearch(root, "loadTurnStep", { contextLines: 1 });
    expect(out).toContain("const before = 1;");
    expect(out).toContain("const after = 2;");
  });

  it("omits context when asked for none", async () => {
    const out = await rgSearch(root, "loadTurnStep", { contextLines: 0 });
    expect(out).not.toContain("const before = 1;");
  });
});

describe("rgSearch case handling", () => {
  it("smart-cases: a mixed-case query does not match lowercase prose", async () => {
    const out = await rgSearch(root, "TurnStep", { contextLines: 0 });
    expect(out).toContain("alpha.ts");
    expect(out).not.toContain("beta.ts");
  });

  it("smart-cases: an all-lowercase query matches any case", async () => {
    const out = await rgSearch(root, "turnstep", { contextLines: 0 });
    expect(out).toContain("beta.ts");
    expect(out).toContain("alpha.ts");
  });

  it("honours an explicit case-sensitive request", async () => {
    const out = await rgSearch(root, "turnstep", { caseSensitive: true, contextLines: 0 });
    expect(out).toContain("beta.ts");
    expect(out).not.toContain("alpha.ts");
  });
});

describe("rgSearch literal vs regex", () => {
  it("treats the query as a literal by default", async () => {
    const out = await rgSearch(root, "config.get(name)", { contextLines: 0 });
    expect(out).toContain("regexy.ts");
  });

  it("does not let literal punctuation match as a wildcard", async () => {
    // `.` is literal here, so this must NOT match "config.get".
    const out = await rgSearch(root, "configXget", { contextLines: 0 });
    expect(out).toBe("(no matches)");
  });

  it("supports real patterns when regex is requested", async () => {
    const out = await rgSearch(root, "config\\.(get|set)", { regex: true, contextLines: 0 });
    expect(out).toContain("regexy.ts");
  });

  it("hands back rg's own diagnostic for a malformed pattern", async () => {
    const out = await rgSearch(root, "config(", { regex: true });
    expect(out).toContain("search error");
    expect(out.length).toBeGreaterThan("(search error: 2)".length);
  });
});

describe("rgSearch glob filters", () => {
  it("restricts results with include globs", async () => {
    const out = await rgSearch(root, "TurnStep", { include: ["*.md"], contextLines: 0 });
    expect(out).toContain("notes.md");
    expect(out).not.toContain("alpha.ts");
  });

  it("drops results with exclude globs", async () => {
    const out = await rgSearch(root, "TurnStep", { exclude: ["*.test.ts"], contextLines: 0 });
    expect(out).toContain("alpha.ts");
    expect(out).not.toContain("alpha.test.ts");
  });
});

describe("rgSearch output modes", () => {
  it("files mode returns paths without match bodies", async () => {
    const out = await rgSearch(root, "TurnStep", { mode: "files" });
    expect(out).toContain("alpha.ts");
    expect(out).not.toContain("loadTurnStep()");
  });

  it("count mode returns per-file totals", async () => {
    const out = await rgSearch(root, "TurnStep", { mode: "count" });
    expect(out).toMatch(/alpha\.ts:\d+/);
  });

  it("reports no matches plainly", async () => {
    const out = await rgSearch(root, "definitelyNotPresentAnywhere");
    expect(out).toBe("(no matches)");
  });
});

describe("rgSearch failure classification", () => {
  it("names a timeout, with the limit and how to narrow, instead of 'unknown'", () => {
    // execFile reports a timeout kill as code null + killed, never as an exit code.
    const out = describeRgFailure({ code: null, killed: true, signal: "SIGTERM" }, "files", 60);
    expect(out).toMatch(/^\(search error: timed out \(cut at 10000 ms\)/);
    expect(out).toContain("narrow");
    expect(out).not.toContain("unknown");
  });

  it("reports the deadline that actually cut the run", () => {
    const out = describeRgFailure(
      { code: null, killed: true, signal: "SIGTERM" },
      "files",
      60,
      "cut at 24000 ms (learned)"
    );
    expect(out).toMatch(/^\(search error: timed out \(cut at 24000 ms \(learned\)\)/);
  });

  it("names a foreign signal, a buffer overflow and a bare exit code", () => {
    expect(describeRgFailure({ code: null, signal: "SIGKILL" }, "files", 60)).toContain("SIGKILL");
    expect(
      describeRgFailure({ code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" }, "content", 60)
    ).toContain("exceeded 2 MB");
    expect(describeRgFailure({ code: 2 }, "content", 60)).toBe(
      "(search error: rg exited with code 2)"
    );
  });

  it("keeps the hits an interrupted run produced and drops the cut-off last line", () => {
    const out = describeRgFailure(
      { code: null, killed: true, signal: "SIGTERM", stdout: "src/a.ts\nsrc/b.ts\nsrc/c" },
      "files",
      60
    );
    expect(out.split("\n").slice(0, 2)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(out).not.toContain("src/c\n");
    expect(out).toMatch(/\n\[search incomplete: timed out \(cut at 10000 ms\)/);
    expect(countSearchMatchLines(out)).toBe(2);
  });

  it("keeps rg's cause lines and offers escaping before regex:false for a bad regex", async () => {
    const out = await rgSearch(root, 'listen(EVENT.KEYDOWN|"keydown"', { regex: true });
    expect(out).toContain("regex parse error");
    expect(out.split("\n").length).toBeGreaterThan(2);
    const hint = out.split("\n").at(-1)!;
    expect(hint.indexOf("backslash")).toBeGreaterThan(-1);
    expect(hint.indexOf("backslash")).toBeLessThan(hint.indexOf("regex:false"));
  });

  it("names a missing search path", async () => {
    const out = await rgSearch(path.join(root, "gone"), "x");
    expect(out).toBe(`(search error: path does not exist: ${path.join(root, "gone")})`);
  });

  it("returns rg's own diagnostic for a malformed pattern", async () => {
    const out = await rgSearch(root, "(", { regex: true });
    expect(out).toMatch(/^\(search error: .*(parse|regex|unclosed)/i);
  });
});

describe("rgSearch files / count totals", () => {
  it("cuts a file list at max_matches and says how many exist", async () => {
    for (let index = 0; index < 8; index += 1) {
      writeFileSync(path.join(root, "src", `bulk-${index}.ts`), "bulkmarker\n");
    }
    const out = await rgSearch(root, "bulkmarker", { mode: "files", maxMatches: 3 });
    const lines = out.split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[3]).toMatch(/^\[showing 3 of 8 files — narrow /);
    expect(countSearchMatchLines(out)).toBe(3);
  });

  it("leaves a list within the cap untouched", async () => {
    const out = await rgSearch(root, "TurnStep", { mode: "count", maxMatches: 60 });
    expect(out).not.toContain("[showing");
  });
});

describe("rgSearch total cap with hyphenated file names", () => {
  it("counts a match in notes-2024-01-15.md as a match, not as context", async () => {
    for (const day of ["15", "16", "17"]) {
      writeFileSync(
        path.join(root, `notes-2024-01-${day}.md`),
        ["intro", "needle one", "middle", "needle two", "outro"].join("\n")
      );
    }
    const out = await rgSearch(root, "needle", { maxMatches: 3, contextLines: 1 });
    const matchLines = out.split("\n").filter((line) => /^\S+:\d+:needle/.test(line));
    expect(matchLines).toHaveLength(3);
    expect(out).toContain("stopped at 3 matches in total");
    expect(out).toMatch(/notes-2024-01-\d+\.md-\d+-intro/);
  });

  it("keeps the plain spelling for a single-file scope", async () => {
    writeFileSync(path.join(root, "solo.txt"), "alpha\nneedle\nomega\n");
    const out = await rgSearch(path.join(root, "solo.txt"), "needle", { contextLines: 1 });
    expect(out).toBe("1-alpha\n2:needle\n3-omega");
  });
});

describe("rgGlob", () => {
  it("reports how many files a cut hid", async () => {
    const result = await rgGlob(root, "*.ts", 2);
    expect(result.files).toHaveLength(2);
    expect(result.total).toBe(4);
    expect(result.incomplete).toBeUndefined();
  });

  it("an empty match is complete; a missing directory is an error, not 'no matches'", async () => {
    expect(await rgGlob(root, "*.nothing")).toEqual({ files: [], total: 0 });
    const missing = await rgGlob(path.join(root, "gone"), "*.ts");
    expect(missing.files).toEqual([]);
    expect(missing.incomplete).toMatch(/not a directory/);
  });
});

describe("rgSearch and credential files", () => {
  beforeEach(() => {
    writeFileSync(path.join(root, ".env"), "API_TOKEN=turnstep-demo\n");
    writeFileSync(path.join(root, "credentials.json"), '{"note":"turnstep-demo"}\n');
    mkdirSync(path.join(root, "certs"), { recursive: true });
    writeFileSync(path.join(root, "certs", "localhost.PEM"), "turnstep-demo\n");
  });

  it("returns no line of a credential file from a directory walk, in any mode", async () => {
    for (const mode of ["content", "files", "count"] as const) {
      const out = await rgSearch(root, "turnstep-demo", { mode });
      expect(out, mode).not.toMatch(/\.env|credentials\.json|localhost\.PEM/i);
    }
    expect(await rgSearch(root, "TurnStep", { mode: "files" })).toContain("alpha.ts");
  });

  it("still lists a credential file's name and searches a file named as the scope", async () => {
    expect((await rgGlob(root, "*.json")).files).toContain("credentials.json");
    expect(await rgSearch(path.join(root, ".env"), "turnstep-demo")).toContain("API_TOKEN");
  });
});
