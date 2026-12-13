#!/usr/bin/env node
/**
 * diagnose-memory-list.mjs — root-cause probe for "memory chips show counts, list is empty".
 *
 * Read-only: opens memories.db in SQLite readOnly mode. Safe to run while Mokun
 * is open (WAL readers don't block writers).
 *
 * Run:  node diagnose-memory-list.mjs
 *
 * The Swift memory pane renders the category chips from `getMemoryStats`
 * (COUNT over live_memories, no confidence filter) and the main list from
 * `listMemories` (live_memories WHERE confidence >= 0.011). A divergence
 * between those two queries is the only way chips show data while the list
 * is empty. This script checks both mechanisms:
 *
 *   A) live rows with confidence <= 0.011  → counted by chips, filtered by list
 *   B) rows whose JSON shape fails Swift's strict [MemoryRecord] decode →
 *      the decode is all-or-nothing (`try? decode ... ?? []`), so ONE poison
 *      row blanks the entire list while stats (plain numbers) still decode.
 */
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const configDir = path.join(os.homedir(), "Library/Application Support/mokun");
const dbPath = path.join(configDir, "memories.db");

if (!fs.existsSync(dbPath)) {
  console.error(`No memories.db at ${dbPath}`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
console.log(`DB: ${dbPath}\n`);

// ── Map workspace hashes → project names for readable output ──────────────
const hashToName = new Map();
try {
  const index = JSON.parse(
    fs.readFileSync(path.join(configDir, "Chat Projects/index.json"), "utf-8")
  );
  for (const p of index.projects ?? []) {
    if (typeof p.rootPath === "string" && fs.existsSync(p.rootPath)) {
      const canon = fs.realpathSync.native(p.rootPath);
      const h = createHash("sha256").update(canon).digest("hex").slice(0, 16);
      hashToName.set(h, p.name ?? path.basename(canon));
    } else if (typeof p.rootPath === "string") {
      const h = createHash("sha256").update(p.rootPath).digest("hex").slice(0, 16);
      hashToName.set(h, `${p.name ?? "?"} (missing folder)`);
    }
  }
  const cw = path.join(configDir, "Chat Workspace");
  if (fs.existsSync(cw)) {
    const h = createHash("sha256").update(fs.realpathSync.native(cw)).digest("hex").slice(0, 16);
    hashToName.set(h, "Mokun Chat (shared space)");
  }
  hashToName.set("global-user", "global-user (preferences)");
} catch {
  /* best-effort labels only */
}
const label = (h) => hashToName.get(h) ?? "(unknown project)";

// ── A) Confidence-floor divergence ────────────────────────────────────────
console.log("═".repeat(72));
console.log("A) Live rows INVISIBLE to the list (confidence <= 0.011, state='live')");
console.log("   These are counted by the chips but filtered out of the list.\n");
const invisible = db
  .prepare(
    `SELECT workspace_hash, COUNT(*) AS invisible_rows,
            MIN(confidence) AS min_conf, MAX(confidence) AS max_conf,
            GROUP_CONCAT(DISTINCT source) AS sources
       FROM memories
      WHERE state = 'live' AND confidence <= 0.011
      GROUP BY workspace_hash`
  )
  .all();
if (invisible.length === 0) {
  console.log("   none — confidence floor is NOT the cause on this machine.\n");
} else {
  for (const row of invisible) {
    console.log(
      `  ⚠ ${label(row.workspace_hash)} [${row.workspace_hash}]: ${row.invisible_rows} row(s), ` +
        `confidence ${row.min_conf}–${row.max_conf}, sources: ${row.sources}`
    );
  }
  console.log(
    "\n  → ROOT CAUSE CONFIRMED (variant A). Chips count these rows; the list\n" +
      "    filters them with `confidence >= 0.011` (legacy floor from the retired\n" +
      "    confidence-0 tombstone convention).\n"
  );
}

// ── B) Chips-vs-list count comparison per workspace ───────────────────────
console.log("═".repeat(72));
console.log("B) Per-workspace: chips count vs list count\n");
const chips = db
  .prepare(
    `SELECT workspace_hash, COUNT(*) AS n FROM memories WHERE state='live' GROUP BY workspace_hash`
  )
  .all();
const listed = new Map(
  db
    .prepare(
      `SELECT workspace_hash, COUNT(*) AS n FROM memories WHERE state='live' AND confidence >= 0.011 GROUP BY workspace_hash`
    )
    .all()
    .map((r) => [r.workspace_hash, r.n])
);
let anyDivergence = false;
for (const row of chips) {
  const listN = listed.get(row.workspace_hash) ?? 0;
  const mark = listN !== row.n ? "⚠" : " ";
  if (listN !== row.n) anyDivergence = true;
  console.log(
    `  ${mark} ${label(row.workspace_hash).padEnd(40)} chips=${String(row.n).padStart(4)}  list=${String(listN).padStart(4)}`
  );
}
if (!anyDivergence) console.log("  (no workspace diverges between chips and list)\n");

// ── C) Swift decode poison (all-or-nothing decode) ────────────────────────
console.log("═".repeat(72));
console.log("C) Rows whose JSON shape would fail Swift's [MemoryRecord] decode");
console.log("   (one poison row blanks the WHOLE list: try? decode ?? [])\n");
const rows = db.prepare(`SELECT * FROM memories WHERE state='live'`).all();
const poison = [];
for (const r of rows) {
  const reasons = [];
  for (const col of ["id", "workspace_hash", "category", "topic", "content", "source"]) {
    if (typeof r[col] !== "string") reasons.push(`${col} is ${typeof r[col]}`);
  }
  for (const col of ["confidence", "created_at", "last_validated_at"]) {
    if (typeof r[col] !== "number") reasons.push(`${col} is ${typeof r[col]} (${String(r[col])})`);
  }
  let tags;
  try {
    tags = JSON.parse(r.tags);
  } catch {
    reasons.push(`tags unparseable: ${String(r.tags)}`);
  }
  if (tags !== undefined) {
    if (!Array.isArray(tags)) reasons.push(`tags is not an array: ${String(r.tags)}`);
    else if (!tags.every((t) => typeof t === "string"))
      reasons.push(`tags has non-string: ${JSON.stringify(r.tags)}`);
  }
  if (reasons.length > 0) poison.push({ id: r.id, ws: r.workspace_hash, reasons });
}
if (poison.length === 0) {
  console.log("  none — decode poison is NOT the cause on this machine.\n");
} else {
  for (const p of poison.slice(0, 20)) {
    console.log(`  ⚠ ${p.id} [${label(p.ws)}]: ${p.reasons.join("; ")}`);
  }
  if (poison.length > 20) console.log(`  … and ${poison.length - 20} more`);
  console.log(
    "\n  → ROOT CAUSE CONFIRMED (variant B). Swift's list decode is all-or-nothing;\n" +
      "    one malformed row returns [] for the whole list while stats still decode.\n"
  );
}

// ── D) Confidence storage classes (TEXT confidence breaks Swift silently) ─
console.log("═".repeat(72));
console.log("D) SQLite storage classes of confidence among live rows\n");
const classes = db
  .prepare(
    `SELECT typeof(confidence) AS t, COUNT(*) AS n FROM memories WHERE state='live' GROUP BY typeof(confidence)`
  )
  .all();
for (const c of classes) console.log(`  ${c.t}: ${c.n}`);
if (classes.some((c) => c.t !== "real" && c.t !== "integer")) {
  console.log("\n  ⚠ Non-numeric confidence found — this IS decode poison (variant B).");
}

console.log("═".repeat(72));
console.log("Done. If A or C printed warnings, that workspace's rows are the bug.");
console.log("Repair (quit Mokun first, on a COPY first!):");
console.log("  cp memories.db memories.db.backup");
console.log(
  "  sqlite3 memories.db \"UPDATE memories SET state='superseded', deleted_at=last_validated_at WHERE state='live' AND confidence <= 0.011;\""
);
