import { describe, expect, it } from "vitest";

import defaults from "../lsp/defaults.json" with { type: "json" };
import { languageIdForExtension } from "../lsp/client.js";
import { isSupportedSymbolExtension } from "./language-parser.js";
import { SOURCE_TEXT_EXTENSIONS, sourceLanguageForExtension } from "./source-languages.js";

describe("source language table", () => {
  it("knows every extension a language server is configured for", () => {
    const served = Object.values(defaults as Record<string, { fileTypes: string[] }>).flatMap(
      (server) => server.fileTypes
    );
    for (const ext of served) {
      expect(sourceLanguageForExtension(ext), ext).toBeDefined();
    }
  });

  it("has a symbol query for every language that names a grammar", () => {
    for (const ext of SOURCE_TEXT_EXTENSIONS) {
      const hasGrammar = sourceLanguageForExtension(ext)?.grammar !== undefined;
      expect(isSupportedSymbolExtension(ext), ext).toBe(hasGrammar);
    }
  });

  it("seeds navigation for the module and C++ spellings that share a grammar", () => {
    for (const ext of ["mts", "cts", "mjs", "cjs", "cc", "cxx", "hh", "kts"]) {
      expect(isSupportedSymbolExtension(ext), ext).toBe(true);
    }
    expect(languageIdForExtension(".mts")).toBe("typescript");
    expect(languageIdForExtension(".cc")).toBe("cpp");
    expect(languageIdForExtension(".tsx")).toBe("typescriptreact");
    expect(languageIdForExtension(".xyz")).toBe("xyz");
  });
});
