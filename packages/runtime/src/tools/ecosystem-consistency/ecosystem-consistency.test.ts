import { describe, expect, it } from "vitest";
import { analyzePythonConsistency } from "./python-consistency.js";
import { analyzeRustConsistency } from "./rust-consistency.js";
import { analyzeGoConsistency, parseGoModulePath } from "./go-consistency.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("ecosystem-consistency", () => {
  it("flags missing Python relative import", () => {
    const findings = analyzePythonConsistency(
      "src/game.py",
      "from .pieces import SHAPES\n",
      new Set(["src/game.py"])
    );
    expect(findings.some((f) => f.message.includes("Relative import target not found"))).toBe(true);
  });

  it("flags undefined Python module constant", () => {
    const findings = analyzePythonConsistency(
      "src/game.py",
      "def f():\n  return SHAPES[0]\n",
      new Set(["src/game.py"])
    );
    expect(findings.some((f) => f.message.includes("SHAPES"))).toBe(true);
  });

  it("knows every builtin exception and warning class", () => {
    const findings = analyzePythonConsistency(
      "src/table.py",
      [
        "def get(rows, key):",
        "    if key not in rows:",
        "        raise LookupError(key)",
        "    try:",
        "        return rows[key]",
        "    except (UnicodeDecodeError, ConnectionResetError) as error:",
        "        raise ExceptionGroup('read', [error])",
        "    warn(DeprecationWarning('old'))",
        "    return NotImplemented, Ellipsis",
        ""
      ].join("\n"),
      new Set(["src/table.py"])
    );
    expect(findings).toEqual([]);
  });

  it("passes Python when import exists", () => {
    const paths = new Set(["src/game.py", "src/pieces.py"]);
    const findings = analyzePythonConsistency(
      "src/game.py",
      "from .pieces import SHAPES\n\ndef f():\n  return SHAPES[0]\n",
      paths
    );
    expect(findings.some((f) => f.message.includes("SHAPES"))).toBe(false);
  });

  it("reads an apostrophe in a comment as comment text, not as an open string", () => {
    const source = [
      "# the museum's own names for its rooms",
      "ROOM_MAP = {",
      "    'Hall A': ('Hall A', None),",
      "}",
      "",
      "def resolve(text):",
      "    return ROOM_MAP[text]",
      ""
    ].join("\n");
    const findings = analyzePythonConsistency(
      "venues/rooms.py",
      source,
      new Set(["venues/rooms.py"])
    );
    expect(findings).toEqual([]);
  });

  it("reads a parenthesized or backslash-continued import list as one import", () => {
    const source = [
      "from .sources import (",
      "    SourceRegistry,  # the default registry",
      "    BookSource,",
      ")",
      "from .sources import Reader, \\",
      "    Writer as Out",
      "",
      "def build():",
      "    return SourceRegistry(BookSource(), Reader(), Out())",
      ""
    ].join("\n");
    const findings = analyzePythonConsistency(
      "library/catalog.py",
      source,
      new Set(["library/catalog.py", "library/sources.py"])
    );
    expect(findings).toEqual([]);
  });

  it("still flags a name the parenthesized list does not import", () => {
    const source = "from .sources import (\n    BookSource,\n)\n\nx = Missing(BookSource())\n";
    const findings = analyzePythonConsistency(
      "library/catalog.py",
      source,
      new Set(["library/catalog.py", "library/sources.py"])
    );
    expect(findings.map((f) => f.message)).toEqual([
      "`Missing` is used but not imported or defined in this module"
    ]);
  });

  it("still flags a name used inside code next to a quoted docstring", () => {
    const source = '"""Uses VENUE_MAP in prose only."""\n\ndef f():\n    return VENUE_MAP["a"]\n';
    const findings = analyzePythonConsistency(
      "venues/lookup.py",
      source,
      new Set(["venues/lookup.py"])
    );
    expect(findings.some((f) => f.message.includes("`VENUE_MAP`"))).toBe(true);
  });

  it("does not treat an attribute call as a missing import", () => {
    const findings = analyzePythonConsistency(
      "battle/game.py",
      "from PIL import Image, ImageDraw, ImageFilter\n\ndef glow():\n  d = ImageDraw.Draw(img)\n  layer.filter(ImageFilter.GaussianBlur(2))\n  return MissingName()\n",
      new Set(["battle/game.py"])
    );
    expect(findings.some((f) => f.message.includes("`Draw`"))).toBe(false);
    expect(findings.some((f) => f.message.includes("`GaussianBlur`"))).toBe(false);
    expect(findings.some((f) => f.message.includes("`MissingName`"))).toBe(true);
  });

  it("flags missing Rust mod file", () => {
    const findings = analyzeRustConsistency(
      "src/main.rs",
      "mod renderer;\nfn main() {}\n",
      new Set(["src/main.rs"])
    );
    expect(findings.some((f) => f.message.includes("mod renderer"))).toBe(true);
  });

  it("passes Rust when mod file exists", () => {
    const findings = analyzeRustConsistency(
      "src/main.rs",
      "mod renderer;\nfn main() {}\n",
      new Set(["src/main.rs", "src/renderer.rs"])
    );
    expect(findings).toHaveLength(0);
  });

  it("parses go.mod module path", () => {
    expect(parseGoModulePath("module example.com/foo\n\ngo 1.22\n")).toBe("example.com/foo");
  });

  it("flags missing local Go import path", () => {
    const findings = analyzeGoConsistency(
      "internal/app/main.go",
      'import "example.com/foo/internal/missing"\n',
      "example.com/foo",
      new Set(["internal/app/main.go"])
    );
    expect(findings.length).toBeGreaterThan(0);
  });

  it("passes Python when import exists on disk outside the change set", async () => {
    const { mkdir, writeFile, rm } = await import("node:fs/promises");
    const path = await import("node:path");
    const { runEcosystemConsistencyChecks } = await import("./index.js");
    const root = await makeTempDir("mokun-eco-");
    try {
      await mkdir(path.join(root, "src"), { recursive: true });
      await writeFile(path.join(root, "src", "pieces.py"), "SHAPES = []\n", "utf8");
      await writeFile(path.join(root, "src", "game.py"), "from .pieces import SHAPES\n", "utf8");
      const findings = await runEcosystemConsistencyChecks({
        workspaceRoot: root,
        // Only the importer is in the change set — pieces.py must still resolve.
        relPaths: ["src/game.py"]
      });
      expect(findings.some((f) => f.message.includes("Relative import"))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("skips deleted paths instead of unread errors", async () => {
    const { rm } = await import("node:fs/promises");
    const { runEcosystemConsistencyChecks } = await import("./index.js");
    const root = await makeTempDir("mokun-eco-del-");
    try {
      const findings = await runEcosystemConsistencyChecks({
        workspaceRoot: root,
        relPaths: ["src/gone.py"]
      });
      expect(findings.some((f) => f.message.includes("could not be read"))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
