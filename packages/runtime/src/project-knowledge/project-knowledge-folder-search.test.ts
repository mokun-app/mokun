/**
 * Folder-scoped searches: a file-name feedback lane (a file that shares a rare
 * name with a hit surfaces though its text does not match), reranked with the
 * bundled model when enabled — except for a caller that asked for the fused
 * order (the pre-turn folder block must not wait on the model) — and a page
 * of distinct files on request.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { rerankProjectKnowledgeResults } from "./project-knowledge-rerank.js";
import { fileNameTerms } from "./project-knowledge-search.js";

vi.mock("./project-knowledge-rerank.js", () => ({
  rerankProjectKnowledgeResults: vi.fn(async (_query: string, results: unknown[]) => results)
}));

async function folderIndex(
  files: Record<string, string>
): Promise<{ index: ProjectKnowledgeIndex; root: string }> {
  const root = await makeTempDir("mokun-folder-search-");
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text);
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: await makeTempDir("mokun-folder-search-ws-"),
    embeddingsEnabled: false
  });
  index.configure({ embeddingsEnabled: false, folderRerank: true });
  await index.sync([{ path: root, kind: "read-only" }]);
  return { index, root };
}

describe("folder search rerank routing", () => {
  it("reranks a folder-scoped search, but never one that asked for the fused order", async () => {
    const { index, root } = await folderIndex({
      "Vergaberegeln.md": "# Vergaberegeln\nEs zählen nur gültige Angebote.\n",
      "Angebot.md": "Angebot Serverwartung, gültig bis 31.12.2025\n"
    });
    const rerank = vi.mocked(rerankProjectKnowledgeResults);

    await index.search("gültige Angebote", 8, { pathPrefixes: [root], folderScoped: true });
    expect(rerank.mock.lastCall?.[2]).toEqual({ kind: "local" });

    await index.search("gültige Angebote", 8, {
      pathPrefixes: [root],
      folderScoped: true,
      rerank: false
    });
    expect(rerank.mock.lastCall?.[2]).toBeUndefined();
    await index.close();
  });
});

const names = (results: Array<{ path: string }>) =>
  results.map((result) => path.basename(result.path));

describe("file-name feedback lane", () => {
  it("brings in a file that shares a rare name with a hit, only for folder searches", async () => {
    const { index, root } = await folderIndex({
      "Brightwave_Angebot.md": "Angebot Serverwartung, Jahrespreis 2.400 EUR netto.\n",
      "Brightwave_Nachtrag.md": "Die Rufbereitschaft kostet ab sofort 790 EUR.\n",
      "Nordlicht_Angebot.md": "Angebot Serverwartung, Jahrespreis 2.100 EUR netto.\n"
    });
    const query = "Angebot Serverwartung Jahrespreis";

    expect(names(await index.search(query, 10, { pathPrefixes: [root] }))).not.toContain(
      "Brightwave_Nachtrag.md"
    );
    expect(
      names(await index.search(query, 10, { pathPrefixes: [root], folderScoped: true }))
    ).toContain("Brightwave_Nachtrag.md");
    await index.close();
  });

  it("works in any script", async () => {
    const { index, root } = await folderIndex({
      "Ромашка_Предложение.md": "Предложение: обслуживание серверов, 2400 в год.\n",
      "Ромашка_Исправление.md": "Цена дежурства изменена на 790.\n"
    });
    const hits = await index.search("предложение обслуживание серверов", 10, {
      pathPrefixes: [root],
      folderScoped: true
    });
    expect(names(hits)).toContain("Ромашка_Исправление.md");
    await index.close();
  });

  it("folds a file name like the FTS tokenizer: no extension, accents dropped, any script", () => {
    expect(fileNameTerms("/a/Angebote/Rückmeldung_Datenhafen.msg")).toEqual([
      "ruckmeldung",
      "datenhafen"
    ]);
    expect(fileNameTerms("東京支店_見積.pdf")).toEqual(["東京支店", "見積"]);
    expect(fileNameTerms("a.md")).toEqual([]);
    // Thai / Devanagari vowel and tone marks are part of the word, not accents.
    expect(fileNameTerms("ช่องทาง_मराठी.md")).toEqual(["ช่องทาง", "मराठी"]);
  });
});

describe("unspaced scripts", () => {
  it("finds a chunk by a word inside a Chinese / Japanese / Thai clause", async () => {
    const { index, root } = await folderIndex({
      "auth.md": "ユーザーは認証フローにOAuthを使うことを好む。\n",
      "theme.md": "用户喜欢使用深色模式。\n",
      "thai.md": "ผู้ใช้ชอบช่องทางการชำระเงินแบบใหม่\n",
      "other.md": "Die Rechnung wurde am Montag bezahlt.\n"
    });
    const top = async (query: string) =>
      names(await index.search(query, 3, { pathPrefixes: [root] }))[0];
    expect(await top("認証はどう動く？")).toBe("auth.md");
    expect(await top("深色模式")).toBe("theme.md");
    expect(await top("ช่องทาง")).toBe("thai.md");
    await index.close();
  });
});

describe("distinct files", () => {
  it("returns each file once, its best passage, so the page lists that many files", async () => {
    const clauses = Array.from(
      { length: 120 },
      (_, i) =>
        `§ ${i + 1} Die Serverwartung mit Rufbereitschaft kostet in Position ${i + 1} ${i * 10} Euro.`
    );
    const { index, root } = await folderIndex({
      "Vertrag.md": clauses.join("\n\n"),
      "Notiz.md": "Serverwartung: Kündigungsfrist drei Monate.\n"
    });
    const all = await index.search("Serverwartung Rufbereitschaft", 10, { pathPrefixes: [root] });
    expect(names(all).filter((name) => name === "Vertrag.md").length).toBeGreaterThan(1);

    const distinct = names(
      await index.search("Serverwartung Rufbereitschaft", 10, {
        pathPrefixes: [root],
        distinctFiles: true
      })
    );
    expect(distinct).toEqual([...new Set(distinct)]);
    expect(distinct).toEqual(expect.arrayContaining(["Vertrag.md", "Notiz.md"]));
    await index.close();
  });
});
