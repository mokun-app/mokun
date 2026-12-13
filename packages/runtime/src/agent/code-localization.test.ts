import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildCodeLocalizationBlock,
  buildFolderLocalizationBlock,
  formatCodeLocalizationBlock,
  formatFolderLocalizationBlock,
  localizationTokensForLayer,
  parseFolderLocalizationFiles
} from "./code-localization.js";
import { countTokens } from "../utils/tokenizer.js";
import { failOpenBounds } from "../utils/deadline.js";
import { opClass, resolveDeadline } from "../utils/learned-deadline.js";
import {
  MAX_KNOWLEDGE_SEARCH_RESULTS,
  PROJECT_SEARCH_DEADLINE_MS,
  type ProjectKnowledgeSearchResult
} from "../project-knowledge/project-knowledge-types.js";

afterEach(() => vi.useRealTimers());

const hit = (
  overrides: Partial<ProjectKnowledgeSearchResult> = {}
): ProjectKnowledgeSearchResult => ({
  path: "src/retry.ts",
  title: "src/retry.ts › enforceRetryBudget",
  chunkIndex: 0,
  score: 0.8,
  text: "export function enforceRetryBudget(n: number): boolean {\n  return n < 3;\n}",
  ...overrides
});

describe("code localization budget", () => {
  it("is 1,400 tokens of the default 6,000-token layer and follows the layer", () => {
    expect(localizationTokensForLayer(6_000)).toBe(1_400);
    expect(localizationTokensForLayer(12_000)).toBe(2_800);
    expect(localizationTokensForLayer(900)).toBe(210);
  });
});

describe("code localization block", () => {
  it("formats retrieved symbols with their paths", () => {
    const result = formatCodeLocalizationBlock([hit()], 2_000);
    expect(result.prompt).toContain("LIKELY RELEVANT CODE");
    expect(result.prompt).toContain("enforceRetryBudget");
    expect(result.prompt).toContain("src/retry.ts");
    expect(result.paths).toEqual(["src/retry.ts"]);
  });

  it("names only the tools the request offers", () => {
    const offered = formatCodeLocalizationBlock(
      [hit()],
      2_000,
      undefined,
      new Set(["workspace_read"])
    );
    expect(offered.prompt).toContain("workspace_read");
    expect(offered.prompt).not.toContain("workspace_ls");
    expect(offered.prompt).not.toContain("workspace_navigate");
    const none = formatCodeLocalizationBlock([hit()], 2_000, undefined, new Set());
    expect(none.prompt).not.toMatch(/workspace_/);
    expect(formatCodeLocalizationBlock([hit()], 2_000).prompt).toContain("workspace_navigate");
  });

  it("labels hits as candidates rather than answers", () => {
    const result = formatCodeLocalizationBlock([hit()], 2_000);
    expect(result.prompt.toUpperCase()).toContain("CANDIDATES");
  });

  it("reports paths workspace-relative so they can be read directly", () => {
    const root = path.resolve("/repo");
    const result = formatCodeLocalizationBlock(
      [hit({ path: path.join(root, "src/retry.ts") })],
      2_000,
      root
    );
    expect(result.paths).toEqual(["src/retry.ts"]);
    expect(result.prompt).not.toContain(root);
  });

  it("stays inside the token budget and keeps whole symbols", () => {
    const hits = Array.from({ length: 20 }, (_, i) =>
      hit({
        path: `src/f${i}.ts`,
        title: `src/f${i}.ts › fn${i}`,
        text: Array.from({ length: 30 }, (_, l) => `  const line${l} = ${i};`).join("\n")
      })
    );
    const budget = 600;
    const result = formatCodeLocalizationBlock(hits, budget);

    expect(countTokens(result.prompt)).toBeLessThanOrEqual(budget);
    expect(result.paths.length).toBeGreaterThan(0);
    expect(result.paths.length).toBeLessThan(hits.length);
  });

  it("dedupes files when several chunks come from the same one", () => {
    const result = formatCodeLocalizationBlock(
      [hit({ chunkIndex: 0 }), hit({ chunkIndex: 1, text: "export const B = 2;" })],
      2_000
    );
    expect(result.paths).toEqual(["src/retry.ts"]);
  });

  it("keeps only source files among the candidates", () => {
    const result = formatCodeLocalizationBlock(
      [
        hit({ path: "LICENSE.txt", title: "LICENSE", text: "Permission is hereby granted" }),
        hit({ path: "locales/de-CH.json", title: "de-CH", text: '{ "list": "Liste" }' }),
        hit()
      ],
      2_000
    );
    expect(result.paths).toEqual(["src/retry.ts"]);
    expect(result.prompt).not.toContain("LICENSE");
  });

  it("returns nothing when retrieval comes back empty", async () => {
    const result = await buildCodeLocalizationBlock({
      userMessage: "where is the retry budget enforced",
      search: async () => []
    });
    expect(result).toEqual({ prompt: "", paths: [] });
  });

  it("names only the offered tools when the caller passes the offered set", async () => {
    const result = await buildCodeLocalizationBlock({
      userMessage: "where is the retry budget enforced",
      search: async () => [hit()],
      offeredToolNames: new Set(["workspace_read"])
    });
    expect(result.prompt).toContain("workspace_read");
    expect(result.prompt).not.toContain("workspace_navigate");
    expect(result.prompt).not.toContain("workspace_ls");
  });

  it("degrades to nothing when retrieval throws — never blocks the turn", async () => {
    const result = await buildCodeLocalizationBlock({
      userMessage: "where is the retry budget enforced",
      search: async () => {
        throw new Error("index locked");
      }
    });
    expect(result.prompt).toBe("");
  });

  it("gives up on a hung index at the shared project-search prior and backs the class off", async () => {
    vi.useFakeTimers();
    const key = opClass("search", "project-knowledge");
    const bounds = failOpenBounds(PROJECT_SEARCH_DEADLINE_MS);
    expect(resolveDeadline(key, bounds)).toMatchObject({
      ms: PROJECT_SEARCH_DEADLINE_MS,
      basis: "prior"
    });
    const pending = buildCodeLocalizationBlock({
      userMessage: "where is the retry budget enforced",
      search: () => new Promise(() => {})
    });
    await vi.advanceTimersByTimeAsync(PROJECT_SEARCH_DEADLINE_MS);
    expect((await pending).prompt).toBe("");
    expect(resolveDeadline(key, bounds)).toMatchObject({
      ms: 2 * PROJECT_SEARCH_DEADLINE_MS,
      backoff: 1
    });
  });

  it("does not query the index for a message too short to be a query", async () => {
    let calls = 0;
    const result = await buildCodeLocalizationBlock({
      userMessage: "wo?",
      search: async () => {
        calls++;
        return [hit()];
      }
    });
    expect(calls).toBe(0);
    expect(result.prompt).toBe("");
  });
});

describe("folder localization (chat with a working folder)", () => {
  const folder = "/Users/u/Projekt";
  const folderHit = (rel: string, text: string, ref?: string): ProjectKnowledgeSearchResult => ({
    path: path.join(folder, rel),
    title: rel,
    chunkIndex: 0,
    score: 1,
    text,
    ...(ref ? { ref } : {})
  });
  const hits = [
    folderHit(
      "Notizen/Vergaberegeln.md",
      "# Vergaberegeln\n2. Es zählen nur Angebote, die am Tag der Vergabeentscheidung gültig sind."
    ),
    folderHit("Angebote/CloudNord_Angebot.eml", "Serverwartung 1.800,00", "msg=1"),
    folderHit("Notizen/Vergaberegeln.md", "3. Maßgeblich ist der zuletzt angebotene Preis."),
    folderHit(
      "Korrespondenz/CloudNord_Korrektur.eml",
      "Die Rufbereitschaft kostet 790,00 EUR " + "netto ".repeat(60)
    )
  ];

  it("lists each matched file once, relative to the folder, best passage first", () => {
    const block = formatFolderLocalizationBlock(
      hits,
      folder,
      new Set(["search_project_knowledge"])
    );
    const lines = block.split("\n").filter((line) => line.startsWith("- "));
    expect(lines.map((line) => line.split(" — ")[0])).toEqual([
      '- "Notizen/Vergaberegeln.md"',
      '- "Angebote/CloudNord_Angebot.eml" #msg=1',
      '- "Korrespondenz/CloudNord_Korrektur.eml"'
    ]);
    expect(lines[0]).toContain("gültig sind");
    expect(lines[2]!.length).toBeLessThan(260);
    expect(block).toContain("`search_project_knowledge`");
  });

  it("round-trips: the parser returns exactly the files the block lists", () => {
    const block = formatFolderLocalizationBlock(hits, folder, new Set());
    expect(parseFolderLocalizationFiles(block)).toEqual([
      "Notizen/Vergaberegeln.md",
      "Angebote/CloudNord_Angebot.eml",
      "Korrespondenz/CloudNord_Korrektur.eml"
    ]);
    expect(block).toContain("can only be stated after reading or searching");
    expect(parseFolderLocalizationFiles("kein Block")).toEqual([]);
  });

  it("keeps a path containing # or the excerpt separator intact", () => {
    const tricky = [
      folderHit("Notes/C# basics — draft.md", "Generics and delegates"),
      folderHit('Notes/say "hi" #2.md', "Quoted"),
      folderHit("Notes/日本語 — メモ.md", "本文")
    ];
    const block = formatFolderLocalizationBlock(tricky, folder, new Set());
    expect(parseFolderLocalizationFiles(block)).toEqual([
      "Notes/C# basics — draft.md",
      'Notes/say "hi" #2.md',
      "Notes/日本語 — メモ.md"
    ]);
  });

  it("lists every matched file, however many the result page holds", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      folderHit(`Akten/Datei-${i}.md`, `Eintrag ${i}`)
    );
    const block = formatFolderLocalizationBlock(many, folder, new Set());
    expect(block.split("\n").filter((line) => line.startsWith("- "))).toHaveLength(20);
  });

  it("names the search tool only when it is offered", () => {
    expect(formatFolderLocalizationBlock(hits, folder, new Set(["workspace_read"]))).not.toContain(
      "search_project_knowledge"
    );
  });

  it("searches only the working folder, and degrades to nothing on a short request, no hits or a broken index", async () => {
    const calls: unknown[] = [];
    const block = await buildFolderLocalizationBlock({
      userMessage: "Leg eine Tabelle pro gültigem Angebot an.",
      search: async (_query, max, options) => {
        calls.push({ max, ...options });
        return hits;
      },
      folderRoot: folder,
      offeredToolNames: new Set()
    });
    expect(block).toContain("[FOLDER INDEX]");
    // A full page of distinct files in the fused order: the block never waits on the reranker.
    expect(calls).toEqual([
      {
        max: MAX_KNOWLEDGE_SEARCH_RESULTS,
        pathPrefixes: [folder],
        folderScoped: true,
        distinctFiles: true,
        rerank: false
      }
    ]);
    const none = { folderRoot: folder, offeredToolNames: new Set<string>() };
    expect(
      await buildFolderLocalizationBlock({
        ...none,
        userMessage: "danke",
        search: async () => hits
      })
    ).toBe("");
    expect(
      await buildFolderLocalizationBlock({
        ...none,
        userMessage: "Welche Angebote sind gültig?",
        search: async () => []
      })
    ).toBe("");
    expect(
      await buildFolderLocalizationBlock({
        ...none,
        userMessage: "Welche Angebote sind gültig?",
        search: async () => {
          throw new Error("index closed");
        }
      })
    ).toBe("");
  });
});
