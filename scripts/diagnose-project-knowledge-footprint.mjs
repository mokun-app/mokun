#!/usr/bin/env node
/**
 * diagnose-project-knowledge-footprint.mjs — where the bytes of a
 * project-knowledge.db come from: disk bytes per index family (embeddings,
 * chunks, word FTS, trigram), the share each source causes, DB bytes per MB of
 * source text, and rows that outlived their chunk.
 *
 * Read-only: opens the database in SQLite readOnly mode, so it is safe on a
 * live file; measure a copy for a number that stays put while indexing runs.
 * The SQL lives in packages/runtime/src/project-knowledge/
 * project-knowledge-footprint.ts (`measureKnowledgeFootprint`); this script
 * loads its compiled form, so build the runtime first.
 *
 * Run:  npm run build -w @mokun/runtime
 *       node scripts/diagnose-project-knowledge-footprint.mjs <path-to-project-knowledge.db> [--json]
 */
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const MIB = 1024 * 1024;
const MODULE = new URL(
  "../packages/runtime/dist/project-knowledge/project-knowledge-footprint.js",
  import.meta.url
);

const args = process.argv.slice(2);
const asJson = args.includes("--json");
const dbPath = args.find((arg) => !arg.startsWith("--"));

if (!dbPath || !fs.existsSync(dbPath)) {
  console.error("usage: diagnose-project-knowledge-footprint.mjs <project-knowledge.db> [--json]");
  process.exit(1);
}
if (!fs.existsSync(MODULE)) {
  console.error(`${fileURLToPath(MODULE)} is missing — run: npm run build -w @mokun/runtime`);
  process.exit(1);
}

const { measureKnowledgeFootprint } = await import(MODULE.href);
const db = new DatabaseSync(dbPath, { readOnly: true });
const footprint = measureKnowledgeFootprint(db);
db.close();

if (asJson) {
  console.log(JSON.stringify(footprint, null, 2));
  process.exit(0);
}

const mb = (bytes) => (bytes / MIB).toFixed(2);
const count = (n) => (n === null ? "-" : n.toLocaleString("en-US"));
const pad = (value, width) => String(value).padStart(width);

function printTable(header, rows) {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
  const line = (cells) =>
    cells
      .map((cell, i) => (i === 0 ? String(cell).padEnd(widths[i]) : pad(cell, widths[i])))
      .join("  ");
  console.log(line(header));
  for (const row of rows) console.log(line(row));
}

console.log(`DB: ${dbPath}`);
console.log(
  `schema v${footprint.schemaVersion ?? "?"}  file ${mb(footprint.fileBytes)} MB  free ${mb(footprint.freeBytes)} MB\n`
);

if (footprint.families) {
  const total = Object.values(footprint.families).reduce((sum, bytes) => sum + bytes, 0);
  console.log("Index families");
  printTable(
    ["family", "MB", "%"],
    Object.entries(footprint.families).map(([name, bytes]) => [
      name,
      mb(bytes),
      total > 0 ? ((bytes / total) * 100).toFixed(1) : "0.0"
    ])
  );
  console.log("\nLargest tables / indexes");
  printTable(
    ["name", "family", "MB"],
    footprint.tables.slice(0, 8).map((table) => [table.name, table.family, mb(table.bytes)])
  );
} else {
  console.log("Index families: unavailable (this SQLite build has no dbstat)");
}

console.log("\nSources (DB bytes attributed by share of text, vectors by share of vectors)");
printTable(
  [
    "source",
    "MB source",
    "MB text",
    "files",
    "chunks",
    "embedded",
    "at cap",
    "DB MB",
    "B/MB text",
    "B/MB source"
  ],
  [...footprint.sources]
    .sort((a, b) => (b.attributedTotal ?? 0) - (a.attributedTotal ?? 0))
    .map((row) => [
      row.kind ? `${row.label} [${row.kind}]` : row.label,
      mb(row.sourceBytes),
      mb(row.textBytes),
      count(row.fileCount),
      count(row.chunkCount),
      count(row.embeddedCount),
      count(row.filesAtChunkCap),
      row.attributedTotal === null ? "-" : mb(row.attributedTotal),
      row.bytesPerMbText === null ? "-" : Math.round(row.bytesPerMbText).toLocaleString("en-US"),
      row.bytesPerMbSource === null ? "-" : Math.round(row.bytesPerMbSource).toLocaleString("en-US")
    ])
);

console.log("\nOrphans (rows whose chunk or file is gone)");
printTable(
  ["kind", "rows"],
  Object.entries(footprint.orphans).map(([name, rows]) => [name, count(rows)])
);
