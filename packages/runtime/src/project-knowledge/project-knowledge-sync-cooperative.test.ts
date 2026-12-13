/**
 * Ingesting a large file: chunking, token counting and row preparation hand the
 * event loop back in slices, and the rows written are the chunkers' output,
 * unchanged by where the slices fall.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../tools/document/extract-artifact.js";
import { CooperativeSlice, runSteps } from "../utils/cooperative-slice.js";
import { countTokens } from "../utils/tokenizer.js";
import { chunkTitle } from "./project-knowledge-chunking.js";
import { chunkDocumentArtifactSteps } from "./project-knowledge-document-chunks.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { withoutMachineTextSteps } from "./project-knowledge-machine-chunks.js";

interface ChunkRow {
  title: string;
  chunk_index: number;
  text: string;
  token_estimate: number;
  ref: string | null;
  kind: string;
}

const opened: ProjectKnowledgeIndex[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (opened.length) await opened.pop()!.close();
});

/** Invented minutes: 1,100 numbered paragraphs, a few with an oversize run-on and a table, ~400 KB. */
function largeDocument(): string {
  const paragraph = (i: number) =>
    `Punkt ${i}: Die Wartung der Anlage ${i % 37} wird vierteljährlich durch die Haustechnik geprüft ` +
    `und mit der Kostenstelle ${1000 + (i % 40)} abgerechnet; Rückfragen beantwortet Frau Beispiel ` +
    `unter der Nummer ${4000 + i} bis zum ${(i % 28) + 1}.${(i % 12) + 1}.2025.`;
  const parts: string[] = [];
  for (let i = 0; i < 1_100; i++) {
    parts.push(paragraph(i));
    if (i % 300 === 299)
      parts.push(Array.from({ length: 160 }, (_, k) => paragraph(i + k)).join(" "));
    if (i % 250 === 249)
      parts.push(`| Konto | Betrag |\n|---|---|\n| ${4000 + i} | ${i * 17},50 |`);
  }
  return parts.join("\n\n");
}

async function ingest(content: string) {
  const root = await makeTempDir("mokun-coop-folder-");
  const file = path.join(root, "Protokolle.md");
  writeFileSync(file, content);
  const dbPath = path.join(await makeTempDir("mokun-coop-db-"), "knowledge.db");
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: await makeTempDir("mokun-coop-ws-"),
    dbPath,
    embeddingsEnabled: false
  });
  opened.push(index);

  // Every slice check reports "used up": the yields then show whether the pass
  // checks and hands the loop back at all, not how fast this machine chunks,
  // and the rows are written under the densest slicing there is.
  vi.spyOn(CooperativeSlice.prototype, "expired").mockReturnValue(true);
  const yielded = vi.spyOn(CooperativeSlice.prototype, "yield");
  let ticks = 0;
  const ticker = setInterval(() => ticks++, 1);
  await index.sync([{ path: root, kind: "document" }], { waitForVectors: false });
  clearInterval(ticker);
  const yields = yielded.mock.calls.length;
  await index.close();
  opened.pop();

  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rows = db
    .prepare(
      "SELECT title, chunk_index, text, token_estimate, ref, kind FROM project_knowledge_chunks ORDER BY id"
    )
    .all() as unknown as ChunkRow[];
  const label = (db.prepare("SELECT label FROM project_knowledge_files").get() as { label: string })
    .label;
  db.close();
  return { file, label, rows, yields, ticks };
}

const hashOf = (rows: readonly ChunkRow[]) =>
  createHash("sha256")
    .update(
      JSON.stringify(
        rows.map((r) => [r.title, r.chunk_index, r.text, r.token_estimate, r.ref, r.kind])
      )
    )
    .digest("hex")
    .slice(0, 16);

describe("a large file in a sync pass", () => {
  it("hands the event loop back while it is chunked and prepared", async () => {
    const { rows, yields, ticks } = await ingest(largeDocument());
    expect(rows.length).toBeGreaterThan(150);
    // Without the slices no timer fires while the file is chunked.
    expect(yields).toBeGreaterThan(5);
    expect(ticks).toBeGreaterThan(5);
  });

  it("writes the chunkers' output in order, with the token estimate of each text", async () => {
    const { file, label, rows } = await ingest(largeDocument());
    const artifact = await extractDocumentArtifact(file);
    const machine = runSteps(
      withoutMachineTextSteps(artifact, { label, kindWord: "text", sizeBytes: 1 })
    );
    const chunked = runSteps(chunkDocumentArtifactSteps(machine.artifact, label));

    expect(rows.map((row) => row.text)).toEqual(chunked.chunks.map((chunk) => chunk.text));
    expect(rows.map((row) => row.title)).toEqual(
      chunked.chunks.map((chunk) => chunkTitle(label, chunk))
    );
    expect(rows.map((row) => row.chunk_index)).toEqual(rows.map((_, index) => index));
    expect(rows[0]!.kind).toBe("card");
    for (const row of rows.slice(0, 40)) {
      expect(row.token_estimate).toBe(Math.max(8, countTokens(row.text)));
    }
  });

  it("writes the rows the chunkers produced before they were sliced", async () => {
    const { rows } = await ingest(largeDocument());
    // Hash of the rows the unsliced code wrote for this very document.
    expect(rows).toHaveLength(228);
    expect(hashOf(rows)).toBe("605944b15926307d");
  });
});
