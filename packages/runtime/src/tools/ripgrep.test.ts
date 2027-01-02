import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { rebaseGlobsToScope, resolveRgSearchTarget, rgGlob, rgSearch } from "./ripgrep.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("resolveRgSearchTarget", () => {
  it("keeps directories as cwd with pathArgs ['.']", async () => {
    const dir = await makeTempDir("mokun-rg-");
    try {
      const target = await resolveRgSearchTarget(dir);
      expect(target).toEqual({ cwd: dir, pathArgs: ["."] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("scopes a file path to its parent directory + basename (avoids ENOTDIR)", async () => {
    const dir = await makeTempDir("mokun-rg-");
    const file = path.join(dir, "game.js");
    await writeFile(file, "const crt = true;\n", "utf8");
    try {
      const target = await resolveRgSearchTarget(file);
      expect(target).toEqual({ cwd: dir, pathArgs: ["game.js"] });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("rgSearch", () => {
  it("searches inside a single file when root is a file path", async () => {
    const dir = await makeTempDir("mokun-rg-");
    await mkdir(path.join(dir, "js"));
    const file = path.join(dir, "js", "game.js");
    await writeFile(file, "function crtPass() {}\nconst other = 1;\n", "utf8");
    try {
      const hit = await rgSearch(file, "crtPass");
      expect(hit).not.toContain("search error");
      expect(hit).not.toBe("(no matches)");
      // Content mode returns the matching LINE. (This assertion used to check
      // for the basename, which only passed because `-l` suppressed the match
      // bodies — the bug this file's sibling test now guards against.)
      expect(hit).toContain("function crtPass() {}");

      // Scope proof: a token that exists elsewhere in the tree but not in this
      // file must miss, so the file path really did narrow the search.
      await writeFile(path.join(dir, "other.js"), "const elsewhereToken = 1;\n", "utf8");
      expect(await rgSearch(file, "elsewhereToken")).toBe("(no matches)");
      expect(await rgSearch(dir, "elsewhereToken")).toContain("elsewhereToken");

      const miss = await rgSearch(file, "definitely_missing_token_xyz");
      expect(miss).toBe("(no matches)");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("rgSearch content shape", () => {
  it("returns matching lines only by default and cuts a minified line", async () => {
    const dir = await makeTempDir("mokun-rg-shape-");
    await writeFile(
      path.join(dir, "app.py"),
      "import os\n\ndef load_config(path):\n    return open(path).read()\n\nprint('done')\n",
      "utf8"
    );
    await writeFile(
      path.join(dir, "bundle.min.js"),
      `var load_config=function(){${"x=1;".repeat(400)}};\n`,
      "utf8"
    );
    const plain = await rgSearch(dir, "load_config");
    expect(plain).toContain("app.py");
    expect(plain).not.toContain("import os");
    expect(plain).toContain("omitted end of long line");
    expect(plain.length).toBeLessThan(1_000);
    const withContext = await rgSearch(dir, "load_config", { contextLines: 1 });
    expect(withContext).toContain("return open(path).read()");
  });
});

describe("rgSearch context lines", () => {
  it("names the file once per context group and on every match line", async () => {
    const dir = await makeTempDir("mokun-rg-context-");
    await writeFile(
      path.join(dir, "jobs.py"),
      "a = 1\nb = 2\nworkers = 4\nc = 3\nd = 4\ne = 5\nf = 6\ng = 7\nworkers = 8\nh = 9\n",
      "utf8"
    );
    await writeFile(path.join(dir, "other.py"), "x = 0\nworkers = 1\ny = 2\n", "utf8");
    const out = await rgSearch(dir, "workers", { contextLines: 1 });
    const lines = out.split("\n");
    // ripgrep searches files in parallel, so which file comes first is open.
    const matches = lines.filter((line) => /^\S+:\d+:/.test(line)).sort();
    expect(matches).toEqual([
      expect.stringMatching(/jobs\.py:3:workers = 4$/),
      expect.stringMatching(/jobs\.py:9:workers = 8$/),
      expect.stringMatching(/other\.py:2:workers = 1$/)
    ]);
    // Each group opens with its file; the context lines after a match carry only their number.
    expect(lines).toContain("4-c = 3");
    expect(lines).toContain("10-h = 9");
    expect(lines).toContain("3-y = 2");
    expect(lines.filter((line) => /-2-b = 2$/.test(line))).toHaveLength(1);
    expect(lines.filter((line) => /-8-g = 7$/.test(line))).toHaveLength(1);
    expect(lines.filter((line) => /-1-x = 0$/.test(line))).toHaveLength(1);
    expect(lines.find((line) => line.endsWith("-2-b = 2"))).toMatch(/jobs\.py-2-b = 2$/);
  });
});

describe("rgSearch multi-line queries", () => {
  it("finds a literal that spans lines and leaves single-line queries alone", async () => {
    const dir = await makeTempDir("mokun-rg-");
    try {
      await writeFile(
        path.join(dir, "widget.py"),
        "class Box:\n    def __init__(\n        self,\n        *children: Widget,\n    ):\n        pass\n",
        "utf8"
      );
      const query = "    def __init__(\n        self,\n        *children: Widget,";
      const hit = await rgSearch(dir, query);
      expect(hit).not.toContain("search error");
      expect(hit).toContain("*children: Widget,");
      expect(await rgSearch(dir, "def __init__(\n        other,")).toBe("(no matches)");
      expect(await rgSearch(dir, "class Box")).toContain("class Box:");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("workspace-relative globs under a scope", () => {
  async function fixture() {
    const dir = await makeTempDir("mokun-rg-");
    await mkdir(path.join(dir, "events", "sub"), { recursive: true });
    await writeFile(path.join(dir, "events", "sub", "a.py"), "needle = 1\n", "utf8");
    await writeFile(path.join(dir, "events", "b.txt"), "needle = 2\n", "utf8");
    return { dir, scope: path.join(dir, "events") };
  }

  it("rebases a glob that repeats the scope prefix, with ./ and negation", async () => {
    const { dir, scope } = await fixture();
    expect(
      rebaseGlobsToScope(
        ["events/**/*.py", "./events/*.py", "!events/x/**", "**/*.py", "src/*.ts"],
        scope,
        [dir]
      )
    ).toEqual(["**/*.py", "*.py", "!x/**", "**/*.py", "src/*.ts"]);
    expect(rebaseGlobsToScope([`${scope}/*.py`], scope, [])).toEqual(["*.py"]);
  });

  it("rgSearch finds the file with prefixed, ./-prefixed and scope-relative includes", async () => {
    const { dir, scope } = await fixture();
    for (const include of ["events/**/*.py", "./events/**/*.py", "**/*.py"]) {
      const out = await rgSearch(scope, "needle", { include: [include], globBases: [dir] });
      expect(out).toContain("a.py");
      expect(out).not.toContain("b.txt");
    }
  });

  it("rgSearch honours prefixed and plain excludes", async () => {
    const { dir, scope } = await fixture();
    for (const exclude of ["events/**/*.py", "**/*.py"]) {
      const out = await rgSearch(scope, "needle", { exclude: [exclude], globBases: [dir] });
      expect(out).toContain("b.txt");
      expect(out).not.toContain("a.py");
    }
  });

  it("rgGlob lists files for a prefixed pattern and leaves other patterns alone", async () => {
    const { dir, scope } = await fixture();
    const prefixed = await rgGlob(scope, "events/**/*.py", 10, { globBases: [dir] });
    expect(prefixed.files).toEqual([path.join("sub", "a.py")]);
    const other = await rgGlob(scope, "src/**/*.py", 10, { globBases: [dir] });
    expect(other.files).toEqual([]);
  });
});

describe("files git ignores", () => {
  async function repository() {
    const dir = await makeTempDir("mokun-rg-ignored-");
    execFileSync("git", ["init", "-q"], { cwd: dir });
    const files = ["src/main.rs", "src/run.tmp", "target/debug/main.d", "target/debug/main.rs"];
    for (const file of files) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
      await writeFile(path.join(dir, file), "x");
    }
    await writeFile(path.join(dir, ".gitignore"), "target/\n*.tmp\n");
    return dir;
  }

  it("rgGlob leaves them out before the cut and counts them", async () => {
    const dir = await repository();
    const found = await rgGlob(dir, "**/*", 1);
    expect(found).toEqual({ files: [expect.any(String)], total: 2, ignored: 3 });
  });

  it("rgGlob lists them when the pattern or the scope names nothing else", async () => {
    const dir = await repository();
    const scoped = await rgGlob(path.join(dir, "target"), "**/*", 10);
    expect(scoped.total).toBe(2);
    expect(scoped.ignored).toBeUndefined();
    expect((await rgGlob(dir, "src/*.tmp", 10)).files).toEqual([path.join("src", "run.tmp")]);
  });
});
