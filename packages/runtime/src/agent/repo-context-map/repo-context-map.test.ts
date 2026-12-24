import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildRepoContextMap, shouldBuildRepoContextMap } from "./repo-context-map.js";
import { computePageRank } from "./pagerank.js";
import { rankFilesFromSymbolIndex, readSymbolIndexFilesIfPresent } from "./symbol-graph.js";
import {
  estimateMapTokens,
  formatRepoContextMapPrompt,
  renderRepoContextMapText,
  repoContextMapHeaderTokens
} from "./render.js";
import { boostRankedFilesWithSemantic } from "./semantic-rank.js";
import { REPO_CONTEXT_MAP_FILE_RE } from "../../tools/workspace/workspace-scan-utils.js";
import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import type { FileIndexEntry } from "../../symbols/types.js";
import type { RankedFileEntry } from "./types.js";
import { makeTempDir } from "@mokun/core/test-support";
import { projectStatePath } from "../../project-state/project-state-dir.js";

describe("repo context map file pattern", () => {
  it("matches CodeGraph-supported source extensions", () => {
    for (const file of [
      "src/app.ts",
      "lib/main.py",
      "cmd/server.go",
      "src/lib.rs",
      "App.java",
      "main.c",
      "header.h",
      "widget.cpp",
      "Program.cs",
      "index.php",
      "app.rb",
      "View.swift",
      "Main.kt",
      "app.dart",
      "Page.astro",
      "App.svelte",
      "App.vue"
    ]) {
      expect(REPO_CONTEXT_MAP_FILE_RE.test(file), file).toBe(true);
    }
    expect(REPO_CONTEXT_MAP_FILE_RE.test("README.md")).toBe(false);
  });
});

describe("repo-context-map pagerank", () => {
  it("ranks the hub file above a leaf", () => {
    const nodes = ["a.ts", "b.ts", "c.ts"];
    const edges = [
      { from: "b.ts", to: "a.ts", weight: 5 },
      { from: "c.ts", to: "a.ts", weight: 5 },
      { from: "a.ts", to: "b.ts", weight: 1 }
    ];
    const ranks = computePageRank(nodes, edges);
    expect(ranks["a.ts"]!).toBeGreaterThan(ranks["c.ts"]!);
  });

  it("respects personalization seeds", () => {
    const nodes = ["a.ts", "b.ts"];
    const edges = [{ from: "a.ts", to: "b.ts", weight: 1 }];
    const ranks = computePageRank(nodes, edges, { "b.ts": 100 });
    expect(ranks["b.ts"]!).toBeGreaterThan(ranks["a.ts"]!);
  });
});

describe("symbol-index ranker", () => {
  it("ranks files with more incoming references higher", () => {
    const files: Record<string, FileIndexEntry> = {
      "src/util.ts": {
        mtime: 1,
        size: 10,
        symbols: [
          { n: "helper", t: "d", r: [0, 0, 0, 1] },
          { n: "other", t: "r", r: [1, 0, 1, 1] }
        ]
      },
      "src/a.ts": {
        mtime: 1,
        size: 10,
        symbols: [{ n: "helper", t: "r", r: [2, 0, 2, 1] }]
      },
      "src/b.ts": {
        mtime: 1,
        size: 10,
        symbols: [{ n: "helper", t: "r", r: [2, 0, 2, 1] }]
      }
    };
    const { rankedFiles } = rankFilesFromSymbolIndex({
      files,
      personalization: {},
      userMessage: "fix helper usage"
    });
    expect(rankedFiles[0]?.relPath).toBe("src/util.ts");
  });
});

describe("repo context map prompt", () => {
  it("formats non-empty map text", () => {
    const prompt = formatRepoContextMapPrompt("src/a.ts:\ndef foo() { ... }", "symbol-index");
    expect(prompt).toContain("REPO CONTEXT MAP");
    expect(prompt).toContain("src/a.ts");
    expect(estimateMapTokens(prompt)).toBeGreaterThan(10);
  });
});

function mockEmbeddingProvider(
  vectorFor: (text: string, kind: "query" | "document") => number[]
): EmbeddingProvider {
  return {
    id: "mock",
    dimensions: 2,
    isReady: () => true,
    warmup: async () => {},
    embed: async (texts, kind = "document") => texts.map((text) => vectorFor(text, kind))
  };
}

describe("semantic repo context ranking", () => {
  it("boosts semantically relevant files without replacing graph ranking", async () => {
    const rankedFiles: RankedFileEntry[] = [
      { relPath: "src/sidebar.ts", fileRank: 5, symbols: [] },
      { relPath: "src/voice-service.ts", fileRank: 1, symbols: [] }
    ];
    const indexedFiles: Record<string, FileIndexEntry> = {
      "src/sidebar.ts": {
        mtime: 1,
        size: 10,
        symbols: [{ n: "SidebarView", t: "d", r: [0, 0, 0, 1] }]
      },
      "src/voice-service.ts": {
        mtime: 1,
        size: 10,
        symbols: [
          { n: "VoiceService", t: "d", r: [0, 0, 0, 1] },
          { n: "SpeechRecognizer", t: "r", r: [1, 0, 1, 1] },
          { n: "microphonePermission", t: "r", r: [2, 0, 2, 1] }
        ]
      }
    };
    const provider = mockEmbeddingProvider((text) =>
      text.includes("dictation") ||
      text.includes("VoiceService") ||
      text.includes("microphonePermission")
        ? [1, 0]
        : [0, 1]
    );

    const result = await boostRankedFilesWithSemantic({
      rankedFiles,
      indexedFiles,
      userMessage: "dictation does nothing even with microphone permission",
      provider
    });

    expect(result.applied).toBe(true);
    expect(result.rankedFiles[0]?.relPath).toBe("src/voice-service.ts");
  });

  it("ignores weak semantic similarities", async () => {
    const rankedFiles: RankedFileEntry[] = [
      { relPath: "src/sidebar.ts", fileRank: 5, symbols: [] },
      { relPath: "src/voice-service.ts", fileRank: 1, symbols: [] }
    ];
    const provider = mockEmbeddingProvider((text, kind) =>
      kind === "query" ? [1, 0] : text.includes("voice-service") ? [0.5, 0.866] : [0, 1]
    );

    const result = await boostRankedFilesWithSemantic({
      rankedFiles,
      indexedFiles: {},
      userMessage: "dictation microphone permission",
      provider
    });

    expect(result.applied).toBe(false);
    expect(result.rankedFiles[0]?.relPath).toBe("src/sidebar.ts");
  });

  it("embeds the file docs on the interactive lane, ahead of index backfill", async () => {
    const lanes: Array<string | undefined> = [];
    const provider: EmbeddingProvider = {
      ...mockEmbeddingProvider(() => [1, 0]),
      embed: async (texts, _kind = "document", options) => {
        lanes.push(options?.lane);
        return texts.map(() => [1, 0]);
      }
    };

    await boostRankedFilesWithSemantic({
      rankedFiles: [{ relPath: "src/lane-probe.ts", fileRank: 1, symbols: [] }],
      indexedFiles: {},
      userMessage: "dictation microphone permission",
      provider
    });

    expect(lanes).toContain("interactive");
    expect(lanes.filter((lane) => lane !== "interactive")).toEqual([undefined]); // the query: lane by kind
  });

  it("does not run semantic ranking for short one-word queries", async () => {
    let embedCalls = 0;
    const provider = mockEmbeddingProvider(() => {
      embedCalls++;
      return [1, 0];
    });

    const result = await boostRankedFilesWithSemantic({
      rankedFiles: [{ relPath: "src/cat.ts", fileRank: 1, symbols: [] }],
      indexedFiles: {},
      userMessage: "cat",
      provider
    });

    expect(result.applied).toBe(false);
    expect(embedCalls).toBe(0);
  });
});

describe("semantic ranking gate across scripts", () => {
  const embedCallsFor = async (userMessage: string): Promise<number> => {
    let calls = 0;
    const provider = mockEmbeddingProvider(() => {
      calls++;
      return [1, 0];
    });
    await boostRankedFilesWithSemantic({
      rankedFiles: [{ relPath: "src/a.ts", fileRank: 1, symbols: [] }],
      indexedFiles: {},
      userMessage,
      provider
    });
    return calls;
  };

  it.each([
    ["Latin", "dictation fails", "ok"],
    ["Cyrillic", "диктовка сломалась", "да"],
    ["Han", "听写功能失效", "好"]
  ])(
    "runs for a request with several words and skips a one-word one (%s)",
    async (_s, long, short) => {
      expect(await embedCallsFor(long)).toBeGreaterThan(0);
      expect(await embedCallsFor(short)).toBe(0);
    }
  );
});

describe("repo context map prompt budget", () => {
  it("reports the header cost so callers can budget the finished prompt", () => {
    const header = repoContextMapHeaderTokens("symbol-index");
    expect(header).toBeGreaterThan(0);
    const prompt = formatRepoContextMapPrompt("a.ts:\nexport function a() {}", "symbol-index");
    expect(estimateMapTokens(prompt)).toBeGreaterThanOrEqual(header);
  });

  it("renders a prompt that fits the budget once the header is subtracted", async () => {
    const root = await makeTempDir("mokun-repo-map-");
    const ranked: RankedFileEntry[] = [];
    for (let i = 0; i < 40; i++) {
      const relPath = `src/mod${i}.ts`;
      await mkdir(join(root, "src"), { recursive: true });
      await writeFile(
        join(root, relPath),
        Array.from({ length: 60 }, (_, l) => `export function fn${i}_${l}(): void {}`).join("\n"),
        "utf8"
      );
      ranked.push({ relPath, fileRank: 40 - i, symbols: [] });
    }

    const budget = 1_200;
    const mapText = await renderRepoContextMapText(
      root,
      ranked,
      budget - repoContextMapHeaderTokens("symbol-index"),
      new Set()
    );
    const prompt = formatRepoContextMapPrompt(mapText, "symbol-index");

    expect(mapText.length).toBeGreaterThan(0);
    expect(estimateMapTokens(prompt)).toBeLessThanOrEqual(budget);
  });
});

describe("index-supplied paths are untrusted", () => {
  it("drops keys that leave the workspace when the symbol index loads", async () => {
    const root = await makeTempDir("ctx-map-admit-");
    const indexDir = projectStatePath(root, "symbol-index");
    await mkdir(indexDir, { recursive: true });
    const entry = { symbols: [], mtime: 0, size: 0 };
    const files = {
      "../../.aws/credentials": entry,
      "/etc/hosts": entry,
      "C:/Windows/win.ini": entry,
      "src/..\\..\\x.ts": entry,
      "./src/app.ts": entry
    };
    await writeFile(join(indexDir, "index.json"), JSON.stringify({ version: 1, files }));
    expect(Object.keys(await readSymbolIndexFilesIfPresent(root))).toEqual(["src/app.ts"]);
  });

  it("renders no content for a traversal key or a link pointing out of the workspace", async () => {
    const parent = await makeTempDir("ctx-map-outside-");
    const root = join(parent, "ws");
    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(parent, "outside.txt"), "OUTSIDE_SECRET_LINE\nsecond\n");
    await symlink(join(parent, "outside.txt"), join(root, "src/link.ts"));
    const tag = (relPath: string) => ({ relPath, name: "leak", line: 1, rank: 1 });
    const ranked: RankedFileEntry[] = ["../outside.txt", "src/link.ts"].map((relPath) => ({
      relPath,
      fileRank: 1,
      symbols: [tag(relPath)]
    }));
    const text = await renderRepoContextMapText(root, ranked, 4_000, new Set());
    expect(text).not.toContain("OUTSIDE_SECRET_LINE");
  });
});

describe("repo context map without a test-runner branch", () => {
  async function codeTree(): Promise<string> {
    const root = await makeTempDir("ctx-map-gate-");
    await mkdir(join(root, "src"), { recursive: true });
    for (const name of ["a", "b", "c"]) {
      await writeFile(join(root, "src", `${name}.ts`), `export const ${name} = 1;\n`);
    }
    return root;
  }

  it("decides on the workspace alone: a tree with three code files warrants a map", async () => {
    expect(await shouldBuildRepoContextMap(await codeTree())).toBe(true);
    expect(await shouldBuildRepoContextMap(await makeTempDir("ctx-map-empty-"))).toBe(false);
  });

  it("boosts with an injected provider only; none means graph ranking alone", async () => {
    const root = await codeTree();
    const symbolDir = projectStatePath(root, "symbol-index");
    await mkdir(symbolDir, { recursive: true });
    const files = Object.fromEntries(
      ["a", "b", "c"].map((n) => [
        `src/${n}.ts`,
        { mtime: 1, size: 10, symbols: [{ n: `${n}Service`, t: "d", r: [0, 0, 0, 1] }] }
      ])
    );
    await writeFile(join(symbolDir, "index.json"), JSON.stringify({ version: 1, files }));
    const base = { workspaceRoot: root, userMessage: "aService misbehaves", maxMapTokens: 2_000 };

    const without = await buildRepoContextMap(base);
    const provider = mockEmbeddingProvider((text) => (text.includes("aService") ? [1, 0] : [0, 1]));
    const withProvider = await buildRepoContextMap({ ...base, embeddingProvider: provider });

    expect(without.source).not.toContain("semantic");
    expect(withProvider.source).toContain("semantic");
  });
});
