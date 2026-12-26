#!/usr/bin/env npx tsx
/**
 * Live calibration of every embedding-cosine gate that had no committed pack,
 * plus the model-free gates (lexical provenance, steering echo, turn cycle,
 * web passages, memory recall `*-rows.ts`), scored even when the
 * model is unavailable.
 * Scores each pack through the PRODUCTION scoring (same prototypes, same
 * query/document kinds, same pure decision rules) with the bundled model and
 * prints the score distributions plus the confusion at the current constants.
 * The act-class feature-vs-defect pack keeps its own script and fixture
 * (`../calibrate-contrastive-intent.ts --write-fixture`).
 *
 *   npx tsx packages/runtime/src/embeddings/calibration/run-threshold-calibration.ts [--json out.json]
 *
 * Choose thresholds on rows without `ho`; read held-out rows once. Record the
 * measured distribution next to each constant (AGENTS.md, "Calibrating
 * thresholds against the real model"). Exits 0 without weights.
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getLocalEmbeddingProvider } from "../local-embedding-provider.js";
import {
  cosineSimilarity,
  matchContrastiveIntents,
  type ContrastiveEmbedFn
} from "../contrastive-match.js";
import {
  SNIFF_VIEW_EXAMPLES,
  decideActClassRefinement,
  scoreActClassSemantic
} from "../task-harness-semantic.js";
import { SNIFF_ANTI } from "../act-class-prototypes.js";
import {
  DELIVERABLE_FAMILY_ANTI,
  DELIVERABLE_FAMILY_EXAMPLES,
  DELIVERABLE_FAMILY_MARGIN,
  deliverableFamilyFromMatch
} from "../../agent/task-harness/task-harness-deliverable-view.js";
import {
  MEMORY_NEAR_DUPLICATE_SIMILARITY,
  MEMORY_RELATED_SIMILARITY,
  MIN_SEMANTIC_SIMILARITY
} from "../../memory/memory-embedding-service.js";
import {
  SEMANTIC_REPO_CONTEXT_LIMITS,
  fileDocText
} from "../../agent/repo-context-map/semantic-rank.js";
import { SESSION_SEMANTIC_MIN_SCORE } from "../../sessions/session-search.js";
import type { FileIndexEntry } from "../../symbols/types.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  ACT_VIEW_ROWS,
  DELIVERABLE_ROWS,
  SNIFF_NEGATIVES,
  SNIFF_POSITIVES
} from "./packs-intent.js";
import { DELIVERABLE_MEDIA_ROWS } from "./packs-deliverable-media.js";
import {
  MEMORY_DOCS,
  MEMORY_PAIRS,
  MEMORY_QUERIES,
  REPO_FILES,
  REPO_QUERIES,
  SESSION_CHUNKS,
  SESSION_QUERIES
} from "./packs-retrieval.js";
import { lexicalProvenanceRows } from "./provenance-lexical-rows.js";
import { provenanceRows } from "./provenance-rows.js";
import { steeringEchoRows } from "./steering-echo-rows.js";
import { webPassageFusedRows, webPassageRows } from "./web-passage-rows.js";
import { memoryRecallRows } from "./memory-recall-rows.js";
import { turnCycleRows } from "./turn-cycle-rows.js";
import { SEMANTIC_PROVENANCE_BLOCK_SIMILARITY } from "../../agent/provenance/semantic-provenance.js";

interface Row {
  gate: string;
  text: string;
  /** Should the gate fire / is the pair relevant? */
  positive: boolean;
  ho: boolean;
  /** The decision the production rule takes at the current constants. */
  fired: boolean;
  score: number;
  /** Score minus the strongest competitor (anti / next label / runner-up), when the gate has one. */
  margin?: number;
  note?: string;
}

const RUNTIME_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function sniffRows(embed: ContrastiveEmbedFn): Promise<Row[]> {
  const rows: Row[] = [];
  const views = Object.keys(SNIFF_VIEW_EXAMPLES) as Array<keyof typeof SNIFF_VIEW_EXAMPLES>;
  for (const view of views) {
    const cases = [
      ...SNIFF_POSITIVES.filter((row) => row.view === view).map((row) => ({
        ...row,
        positive: true
      })),
      ...SNIFF_NEGATIVES.map((row) => ({ ...row, positive: false })),
      ...SNIFF_POSITIVES.filter((row) => row.view !== view).map((row) => ({
        ...row,
        positive: false
      }))
    ];
    for (const row of cases) {
      const match = await matchContrastiveIntents(
        { query: row.text, labeled: SNIFF_VIEW_EXAMPLES[view], antiExamples: SNIFF_ANTI, embed },
        1
      );
      const best = match.labelScores[0]?.score ?? -1;
      rows.push({
        gate: `sniff:${view}`,
        text: row.text,
        positive: row.positive,
        ho: row.ho === true,
        fired: match.matches.length > 0,
        score: best,
        margin: best - match.antiScore
      });
    }
  }
  return rows;
}

async function actViewRows(embed: ContrastiveEmbedFn): Promise<Row[]> {
  const rows: Row[] = [];
  for (const row of ACT_VIEW_ROWS) {
    const scores = await scoreActClassSemantic(row.text, embed);
    const refined = scores ? decideActClassRefinement("bounded_act", scores) : "bounded_act";
    const top = scores?.labelScores[0];
    const target = row.expect ?? top?.label;
    const score = scores?.labelScores.find((entry) => entry.label === target)?.score ?? -1;
    rows.push({
      gate: `act-view:${row.expect ?? "none"}`,
      text: row.text,
      positive: row.expect !== null,
      ho: row.ho === true,
      fired: row.expect ? refined === row.expect : refined !== "bounded_act",
      score,
      ...(scores ? { margin: score - scores.antiScore } : {}),
      note: `refined=${refined} top=${top?.label}`
    });
  }
  return rows;
}

async function deliverableRows(embed: ContrastiveEmbedFn): Promise<Row[]> {
  const rows: Row[] = [];
  for (const row of [...DELIVERABLE_ROWS, ...DELIVERABLE_MEDIA_ROWS]) {
    const match = await matchContrastiveIntents(
      {
        query: row.text,
        labeled: DELIVERABLE_FAMILY_EXAMPLES,
        antiExamples: DELIVERABLE_FAMILY_ANTI,
        embed,
        minQueryChars: 8,
        marginOverAnti: DELIVERABLE_FAMILY_MARGIN
      },
      1
    );
    const best = match.labelScores[0];
    const got = deliverableFamilyFromMatch(match) ?? null;
    rows.push({
      gate: "deliverable",
      text: row.text,
      positive: row.family !== null,
      ho: row.ho === true,
      fired: got !== null,
      score: best?.score ?? -1,
      margin: (best?.score ?? -1) - match.antiScore,
      ...(got !== row.family ? { note: `expect=${row.family} got=${got}` } : {})
    });
  }
  return rows;
}

async function relevanceRows(input: {
  gate: string;
  docs: ReadonlyArray<{ id: string; text: string }>;
  queries: ReadonlyArray<{ query: string; relevant: string[]; ho?: boolean }>;
  floor: number;
  embed: ContrastiveEmbedFn;
}): Promise<Row[]> {
  const docVectors =
    (await input.embed(
      input.docs.map((doc) => doc.text),
      "document"
    )) ?? [];
  const queryVectors =
    (await input.embed(
      input.queries.map((q) => q.query),
      "query"
    )) ?? [];
  const rows: Row[] = [];
  input.queries.forEach((q, qi) => {
    input.docs.forEach((doc, di) => {
      const score = cosineSimilarity(queryVectors[qi] ?? [], docVectors[di] ?? []);
      rows.push({
        gate: input.gate,
        text: `${q.query} → ${doc.id}`,
        positive: q.relevant.includes(doc.id),
        ho: q.ho === true,
        fired: score >= input.floor,
        score
      });
    });
  });
  return rows;
}

async function memoryPairRows(embed: ContrastiveEmbedFn): Promise<Row[]> {
  const left =
    (await embed(
      MEMORY_PAIRS.map((pair) => pair.a),
      "document"
    )) ?? [];
  const right =
    (await embed(
      MEMORY_PAIRS.map((pair) => pair.b),
      "document"
    )) ?? [];
  return MEMORY_PAIRS.map((pair, index) => {
    const score = cosineSimilarity(left[index] ?? [], right[index] ?? []);
    const band =
      score >= MEMORY_NEAR_DUPLICATE_SIMILARITY
        ? "dup"
        : score >= MEMORY_RELATED_SIMILARITY
          ? "related"
          : "distinct";
    return {
      gate: `memory-pair:${pair.rel}`,
      text: `${pair.a} | ${pair.b}`,
      positive: pair.rel !== "distinct",
      ho: pair.ho === true,
      fired: band === pair.rel,
      score,
      note: `band=${band}`
    };
  });
}

function repoDocs(): Array<{ id: string; text: string }> {
  return REPO_FILES.map((relPath) => {
    const source = readFileSync(path.join(RUNTIME_SRC, relPath), "utf8");
    const symbols: FileIndexEntry["symbols"] = [];
    for (const match of source.matchAll(
      /export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g
    )) {
      symbols.push({ n: match[1]!, t: "d", r: [0, 0, 0, 0] });
    }
    for (const match of source.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from/g)) {
      for (const name of match[1]!.split(",")) {
        const clean = name
          .replace(/^\s*type\s+/, "")
          .split(/\s+as\s+/)[0]!
          .trim();
        if (clean) symbols.push({ n: clean, t: "r", r: [0, 0, 0, 0] });
      }
    }
    return { id: relPath, text: fileDocText(relPath, { mtime: 0, size: 0, symbols }) };
  });
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return Number.NaN;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]!;
}

function summarize(rows: Row[]): void {
  const gates = [...new Set(rows.map((row) => row.gate))];
  for (const gate of gates) {
    for (const split of ["tune", "held-out"] as const) {
      const subset = rows.filter((row) => row.gate === gate && row.ho === (split === "held-out"));
      if (subset.length === 0) continue;
      const pos = subset.filter((row) => row.positive);
      const neg = subset.filter((row) => !row.positive);
      const posScores = pos.map((row) => row.score).sort((a, b) => a - b);
      const negScores = neg.map((row) => row.score).sort((a, b) => a - b);
      const posMargins = pos
        .flatMap((row) => (row.margin === undefined ? [] : [row.margin]))
        .sort((a, b) => a - b);
      const negMargins = neg
        .flatMap((row) => (row.margin === undefined ? [] : [row.margin]))
        .sort((a, b) => a - b);
      const tp = pos.filter((row) => row.fired).length;
      const fp = neg.filter((row) => row.fired).length;
      const fmt = (value: number) => (Number.isNaN(value) ? "—" : value.toFixed(3));
      console.log(
        `${gate.padEnd(26)} ${split.padEnd(8)} pos ${tp}/${pos.length} fired, neg ${fp}/${neg.length} fired | ` +
          `pos score min ${fmt(posScores[0] ?? Number.NaN)} p50 ${fmt(quantile(posScores, 0.5))} | ` +
          `neg score p90 ${fmt(quantile(negScores, 0.9))} max ${fmt(negScores.at(-1) ?? Number.NaN)}` +
          (posMargins.length
            ? ` | pos margin min ${fmt(posMargins[0]!)} p50 ${fmt(quantile(posMargins, 0.5))} | neg margin max ${fmt(negMargins.at(-1) ?? Number.NaN)}`
            : "")
      );
    }
  }
}

async function main(): Promise<void> {
  const jsonIndex = process.argv.indexOf("--json");
  const jsonOut = jsonIndex >= 0 ? process.argv[jsonIndex + 1] : undefined;
  const provider = getLocalEmbeddingProvider();
  const embed: ContrastiveEmbedFn = async (texts, kind) =>
    provider.embed(texts, kind ?? "document");
  const modelFree = [
    ...lexicalProvenanceRows(),
    ...steeringEchoRows(),
    ...turnCycleRows(),
    ...webPassageRows(),
    ...memoryRecallRows()
  ];
  try {
    await provider.embed(["probe"], "document");
  } catch (error) {
    console.log(
      `Embedding model unavailable — model-free gates only (${unknownErrorMessage(error)})`
    );
    summarize(modelFree);
    return;
  }
  console.log(`model ${provider.id}`);

  const rows: Row[] = [
    ...(await sniffRows(embed)),
    ...(await actViewRows(embed)),
    ...(await deliverableRows(embed)),
    ...(await relevanceRows({
      gate: "memory-recall",
      docs: MEMORY_DOCS,
      queries: MEMORY_QUERIES,
      floor: MIN_SEMANTIC_SIMILARITY,
      embed
    })),
    ...(await memoryPairRows(embed)),
    ...(await relevanceRows({
      gate: "repo-context",
      docs: repoDocs(),
      queries: REPO_QUERIES,
      floor: SEMANTIC_REPO_CONTEXT_LIMITS.minScore,
      embed
    })),
    ...(await relevanceRows({
      gate: "session-search",
      docs: SESSION_CHUNKS,
      queries: SESSION_QUERIES,
      floor: SESSION_SEMANTIC_MIN_SCORE,
      embed
    })),
    ...(await provenanceRows(embed, SEMANTIC_PROVENANCE_BLOCK_SIMILARITY)),
    ...(await webPassageFusedRows(provider)),
    ...modelFree
  ];
  summarize(rows);
  for (const row of rows.filter(
    (entry) =>
      entry.note?.includes("WRONG") ||
      entry.note?.includes("VAGUE-PICKED") ||
      entry.note?.includes("MISSED") ||
      entry.note?.includes("FALSE-ALARM")
  )) {
    console.log(`  ${row.gate} ${row.ho ? "[ho] " : ""}${row.text}: ${row.note}`);
  }
  if (jsonOut) {
    writeFileSync(jsonOut, `${JSON.stringify({ model: provider.id, rows }, null, 2)}\n`);
    console.log(`wrote ${jsonOut}`);
  }
  await provider.dispose();
}

void main().catch((error: unknown) => {
  console.error(unknownErrorMessage(error));
  process.exitCode = 1;
});
