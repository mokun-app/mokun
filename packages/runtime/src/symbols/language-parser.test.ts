import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Parser } from "web-tree-sitter";
import {
  loadGrammarLanguage,
  loadRequiredLanguageParsers,
  resetLanguageParserCacheForTests
} from "./language-parser.js";

describe("language parser wasm resolution", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetLanguageParserCacheForTests();
  });

  it("loads the grammar when cwd is a user workspace without node_modules", async () => {
    // `mokun exec` runs with the workspace as cwd (night eval 2026-10-04: ENOENT
    // on <workspace>/node_modules/web-tree-sitter/tree-sitter.wasm).
    const workspace = await makeTempDir("mokun-parser-cwd-");
    vi.spyOn(process, "cwd").mockReturnValue(workspace);
    resetLanguageParserCacheForTests();

    const parsers = await loadRequiredLanguageParsers(["app.js"]);

    const tree = parsers.js!.parser.parse("function hello() { return 1; }");
    expect(tree?.rootNode.type).toBe("program");
  });
});

describe("language parser reuse", () => {
  afterEach(() => {
    resetLanguageParserCacheForTests();
  });

  it("hands out one parser per grammar across calls and extensions", async () => {
    const first = await loadRequiredLanguageParsers(["a.js", "b.jsx"]);
    const second = await loadRequiredLanguageParsers(["c.js"]);
    const python = await loadRequiredLanguageParsers(["d.py"]);

    expect(first.js!.parser).toBe(first.jsx!.parser);
    expect(second.js!.parser).toBe(first.js!.parser);
    expect(python.py!.parser).not.toBe(first.js!.parser);
    expect(second.js!.parser.parse("const a = 1;")?.rootNode.type).toBe("program");
  });
});

describe("language parser caches", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetLanguageParserCacheForTests();
  });

  it("retries the runtime init after a failed one", async () => {
    resetLanguageParserCacheForTests();
    vi.spyOn(Parser, "init").mockRejectedValueOnce(new Error("wasm unavailable"));

    await expect(loadRequiredLanguageParsers(["a.js"])).rejects.toThrow("wasm unavailable");
    const parsers = await loadRequiredLanguageParsers(["a.js"]);

    expect(parsers.js!.parser.parse("const a = 1;")?.rootNode.type).toBe("program");
  });

  it("keeps a patched grammar apart from the unpatched one and loads each once", async () => {
    const identity = (wasm: Uint8Array): Uint8Array => wasm;

    const [plainA, plainB, patchedA, patchedB] = await Promise.all([
      loadGrammarLanguage("javascript"),
      loadGrammarLanguage("javascript"),
      loadGrammarLanguage("javascript", identity),
      loadGrammarLanguage("javascript", identity)
    ]);

    expect(plainA).toBe(plainB);
    expect(patchedA).toBe(patchedB);
    expect(patchedA).not.toBe(plainA);
  });
});

describe("language parser runtime start", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetLanguageParserCacheForTests();
  });

  it("does not start the WASM runtime for files no grammar parses", async () => {
    resetLanguageParserCacheForTests();
    const init = vi.spyOn(Parser, "init");

    const parsers = await loadRequiredLanguageParsers(["notes.md", "settings.json", "Makefile"]);

    expect(parsers).toEqual({});
    expect(init).not.toHaveBeenCalled();
  });

  it("starts it once a parsed language is asked for", async () => {
    resetLanguageParserCacheForTests();
    const init = vi.spyOn(Parser, "init");

    const parsers = await loadRequiredLanguageParsers(["notes.md", "main.py"]);

    expect(Object.keys(parsers)).toEqual(["py"]);
    expect(init).toHaveBeenCalledTimes(1);
  });
});
