import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  clearWorkspaceSearchCache,
  lowerPreservingLength,
  MAX_CACHED_SEARCH_ROOTS,
  rankFuzzyPaths,
  scoreFuzzyPath,
  searchWorkspaceFiles
} from "./workspace-file-search.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const CANDIDATES = [
  "packages/runtime/src/agent/orchestrator/orchestrator.ts",
  "packages/runtime/src/agent/orchestrator/phases/run-loop.ts",
  "packages/swift-gui/Mokun/Views/ChatView.swift",
  "packages/swift-gui/Mokun/Views/Chat/ChatInputView.swift",
  "apps/tauri-gui/src/features/editor/WorkspaceEditor.tsx",
  "README.md",
  "docs/readme-old.md"
];

describe("scoreFuzzyPath", () => {
  it("reports positions in the original path when a lower-cased character changes length", () => {
    const candidate = "docs/İstanbul-notes.md";
    const match = scoreFuzzyPath("notes", candidate);
    expect(match).not.toBeNull();
    expect(match!.positions.map((index) => candidate[index])).toEqual([..."notes"]);
    const ranked = rankFuzzyPaths("istanbul", [candidate]);
    expect(ranked[0]!.positions.map((index) => candidate[index]!.toLowerCase().charAt(0))).toEqual([
      ..."istanbul"
    ]);
  });

  it("matches subsequences case-insensitively and reports positions", () => {
    const match = scoreFuzzyPath("wsed", "apps/WorkspaceEditor.tsx");
    expect(match).not.toBeNull();
    const chars = match!.positions.map((index) => "apps/WorkspaceEditor.tsx"[index]!.toLowerCase());
    expect(chars.join("")).toBe("wsed");
  });

  it("rejects non-matches", () => {
    expect(scoreFuzzyPath("xyz", "src/app.ts")).toBeNull();
    expect(scoreFuzzyPath("   ", "src/app.ts")).toBeNull();
  });

  it("requires every whitespace token, in order", () => {
    expect(scoreFuzzyPath("runtime loop", CANDIDATES[1]!)).not.toBeNull();
    expect(scoreFuzzyPath("loop runtime", CANDIDATES[1]!)).toBeNull();
  });
});

describe("rankFuzzyPaths", () => {
  it("ranks an exact basename above a scattered path match", () => {
    const ranked = rankFuzzyPaths("readme", CANDIDATES);
    expect(ranked[0]!.path).toBe("README.md");
  });

  it("prefers basename word-boundary hits (camel humps)", () => {
    const ranked = rankFuzzyPaths("civ", CANDIDATES);
    expect(ranked[0]!.path).toBe("packages/swift-gui/Mokun/Views/Chat/ChatInputView.swift");
  });

  it("uses directory hints to disambiguate", () => {
    const ranked = rankFuzzyPaths("phases orch", CANDIDATES);
    expect(ranked).toHaveLength(0);
    const hinted = rankFuzzyPaths("orchestrator run", CANDIDATES);
    expect(hinted[0]!.path).toBe("packages/runtime/src/agent/orchestrator/phases/run-loop.ts");
  });

  it("caps results at the limit", () => {
    expect(rankFuzzyPaths("s", CANDIDATES, 2)).toHaveLength(2);
  });

  it("ranks the same with caller-kept lower-cased candidates", () => {
    const candidates = [...CANDIDATES, "src/İstanbul/Rapor.ts", "src\\win\\Chat.cs"];
    const lowered = candidates.map(lowerPreservingLength);
    for (const query of ["s", "chat view", "orchestrator run", "rapor", "win/chat", "zzz", " "]) {
      expect(rankFuzzyPaths(query, candidates, 50, lowered)).toEqual(
        rankFuzzyPaths(query, candidates, 50)
      );
    }
  });

  it("rejects a candidate whose characters are not all present in order", () => {
    expect(rankFuzzyPaths("run loop", CANDIDATES).map((match) => match.path)).toEqual([
      "packages/runtime/src/agent/orchestrator/phases/run-loop.ts"
    ]);
    expect(rankFuzzyPaths("loop run", CANDIDATES)).toEqual([]);
  });
});

describe("searchWorkspaceFiles (walk fallback outside git)", () => {
  let root = "";

  beforeEach(() => {
    clearWorkspaceSearchCache();
    root = makeTempDirSync("mokun-file-search-");
    mkdirSync(path.join(root, "src", "components"), { recursive: true });
    mkdirSync(path.join(root, "node_modules", "pkg"), { recursive: true });
    writeFileSync(path.join(root, "src", "components", "Button.tsx"), "");
    writeFileSync(path.join(root, "src", "index.ts"), "");
    writeFileSync(path.join(root, "node_modules", "pkg", "Button.js"), "");
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    clearWorkspaceSearchCache();
  });

  it("finds files and skips noise directories", async () => {
    const result = await searchWorkspaceFiles(root, "button");
    expect(result.results.map((entry) => entry.path)).toEqual(["src/components/Button.tsx"]);
    expect(result.truncated).toBe(false);
  });

  it("re-lists when the change revision moves", async () => {
    await searchWorkspaceFiles(root, "card", { revision: 1 });
    writeFileSync(path.join(root, "src", "Card.tsx"), "");
    const stale = await searchWorkspaceFiles(root, "card", { revision: 1 });
    expect(stale.results).toHaveLength(0);
    const fresh = await searchWorkspaceFiles(root, "card", { revision: 2 });
    expect(fresh.results.map((entry) => entry.path)).toEqual(["src/Card.tsx"]);
  });

  it("returns no results for an empty query", async () => {
    const result = await searchWorkspaceFiles(root, "  ");
    expect(result.results).toEqual([]);
    expect(result.candidateCount).toBeGreaterThan(0);
  });

  it("lists the oldest root again once more roots than the bound were searched", async () => {
    const others = Array.from({ length: MAX_CACHED_SEARCH_ROOTS }, (_, i) => {
      const other = makeTempDirSync(`mokun-file-search-other-${i}-`);
      writeFileSync(path.join(other, "notes.md"), "");
      return other;
    });
    try {
      await searchWorkspaceFiles(root, "card", { revision: 1 });
      writeFileSync(path.join(root, "src", "Card.tsx"), "");
      expect((await searchWorkspaceFiles(root, "card", { revision: 1 })).results).toHaveLength(0);

      for (const other of others) await searchWorkspaceFiles(other, "notes", { revision: 1 });

      const relisted = await searchWorkspaceFiles(root, "card", { revision: 1 });
      expect(relisted.results.map((entry) => entry.path)).toEqual(["src/Card.tsx"]);
    } finally {
      for (const other of others) rmSync(other, { recursive: true, force: true });
    }
  });
});
