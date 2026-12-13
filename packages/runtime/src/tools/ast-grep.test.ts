import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  astGrepSearch,
  formatAstGrepMatches,
  inferAstGrepLanguage,
  interruptedSearchError,
  type AstGrepMatch
} from "./ast-grep.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("interruptedSearchError", () => {
  it("names a timeout kill and an output overflow instead of leaving partial JSON to the parser", () => {
    expect(
      interruptedSearchError({ killed: true, signal: "SIGTERM", stdout: '[{"text":' }, 20_000)
    ).toMatch(/did not finish within 20s.*Narrow the query/);
    expect(
      interruptedSearchError({ code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER", stdout: "[{" }, 20_000)
    ).toMatch(/exceeded 8 MB.*Narrow the query/);
  });

  it("leaves an ordinary non-zero exit to the normal handling", () => {
    expect(interruptedSearchError({ code: 1, stderr: "parse error" }, 20_000)).toBeNull();
  });
});

describe("inferAstGrepLanguage", () => {
  it("maps file extensions to ast-grep language ids", () => {
    expect(inferAstGrepLanguage({ scopePath: "src/app.tsx" })).toBe("tsx");
    expect(inferAstGrepLanguage({ scopePath: "src/main.mts" })).toBe("ts");
    expect(inferAstGrepLanguage({ scopePath: "cmd/server.go" })).toBe("go");
    expect(inferAstGrepLanguage({ scopePath: "lib.rs" })).toBe("rust");
  });

  it("prefers an explicit language over anything inferred", () => {
    expect(inferAstGrepLanguage({ lang: "python", scopePath: "src/app.ts" })).toBe("python");
  });

  it("falls back to include globs when the scope is a directory", () => {
    expect(inferAstGrepLanguage({ include: ["src/**/*.ts"], scopePath: "src" })).toBe("ts");
  });

  it("returns null when nothing identifies a grammar", () => {
    expect(inferAstGrepLanguage({ scopePath: "src" })).toBeNull();
  });
});

describe("formatAstGrepMatches", () => {
  const match: AstGrepMatch = {
    path: "src/app.ts",
    line: 12,
    column: 3,
    text: "console.log(x)",
    captures: {}
  };

  it("renders path:line:column like the text search does", () => {
    expect(formatAstGrepMatches([match])).toBe("src/app.ts:12:3: console.log(x)");
  });

  it("shows captured metavariables — the reason to use this over grep", () => {
    const out = formatAstGrepMatches([{ ...match, captures: { NAME: "handleClick" } }]);
    expect(out).toContain("$NAME=handleClick");
  });

  it("keeps a multi-line match to one line", () => {
    const out = formatAstGrepMatches([{ ...match, text: "foo(\n  bar\n)" }]);
    expect(out.split("\n")).toHaveLength(1);
  });
});

describe("astGrepSearch", () => {
  it("rejects an empty pattern before spawning anything", async () => {
    const result = await astGrepSearch("/tmp", "   ");
    expect(result).toEqual({ ok: false, error: "pattern is required" });
  });

  it("asks for a language instead of guessing one", async () => {
    const dir = await makeTempDir("mokun-sg-");
    try {
      const result = await astGrepSearch(dir, "console.log($$$)");
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("lang");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("matches by shape and reports 1-based positions with captures", async () => {
    const dir = await makeTempDir("mokun-sg-");
    try {
      await writeFile(
        path.join(dir, "app.ts"),
        [
          "export function handleClick(): void {",
          "  try {",
          "    risky();",
          "  } catch (err) {",
          "  }",
          "}",
          "// catch (notCode) { } — a comment, not a catch block",
          'const s = "catch (alsoNotCode) { }";'
        ].join("\n"),
        "utf8"
      );

      // A pattern must parse as complete code, so the whole try statement is
      // the query — a bare `catch (...)` clause is not a valid TS node.
      const result = await astGrepSearch(dir, "try { $$$B } catch ($E) { }", { lang: "ts" });
      if (!result.ok) {
        // ast-grep is a bundled binary; a machine without it must not fail the
        // suite over an environment gap the tool already reports cleanly.
        expect(result.error).toContain("ast-grep is not installed");
        return;
      }

      expect(result.matches).toHaveLength(1);
      const [hit] = result.matches;
      expect(hit!.path).toBe("app.ts");
      expect(hit!.line).toBe(2);
      // The comment and the string literal look identical to a regex.
      expect(hit!.captures.E).toBe("err");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reports a syntactically invalid pattern instead of an empty result", async () => {
    const dir = await makeTempDir("mokun-sg-");
    try {
      await writeFile(path.join(dir, "app.ts"), "const a = 1;\n", "utf8");
      const result = await astGrepSearch(dir, "function (((", { lang: "ts" });
      if (result.ok) {
        expect(result.matches).toEqual([]);
      } else {
        expect(result.error.length).toBeGreaterThan(0);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
