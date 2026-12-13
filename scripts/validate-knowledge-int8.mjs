#!/usr/bin/env node
/**
 * validate-knowledge-int8.mjs — does storing project-knowledge vectors as int8
 * (or float16) change what a search returns? Loads the vectors of the dominant
 * model from a project-knowledge.db (schema v5 BLOBs, or the v4 JSON text a
 * not yet migrated copy holds), samples stored vectors as
 * queries and compares the exact Float32 cosine top-k of each against the top-k
 * over the quantized documents. The query stays Float32 in every variant: only
 * the stored side is quantized, as it would be on disk.
 *
 * Read-only: opens the database in SQLite readOnly mode; measure a copy.
 * Quantization comes from the compiled codec
 * (packages/runtime/src/embeddings/vector-codec.ts),
 * so build the runtime first.
 *
 * Run:  npm run build -w @mokun/runtime
 *       node scripts/validate-knowledge-int8.mjs <project-knowledge.db> [--queries N=500] [--k 10,30] [--seed S=1] [--json]
 */
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

// A search returns ten hits and RRF fusion plus the reranker reorder them anyway,
// so a variant may lose one top-10 neighbour in fifty on average (mean overlap)
// and at most one in ten in all but the worst 5 % of queries (p5 overlap).
const THRESHOLDS = { overlapK: 10, meanOverlap: 0.98, p5Overlap: 0.9 };

const MODULE = new URL("../packages/runtime/dist/embeddings/vector-codec.js", import.meta.url);

function parseArgs(argv) {
  const options = { queries: 500, ks: [10, 30], seed: 1, json: false, dbPath: undefined };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split("=");
    const next = () => inline ?? argv[++i];
    if (flag === "--json") options.json = true;
    else if (flag === "--queries") options.queries = Number(next());
    else if (flag === "--k") options.ks = String(next()).split(",").map(Number);
    else if (flag === "--seed") options.seed = Number(next());
    else if (!flag.startsWith("--")) options.dbPath = argv[i];
  }
  const positive = (n) => Number.isInteger(n) && n > 0;
  if (
    !options.dbPath ||
    !positive(options.queries) ||
    !options.ks.every(positive) ||
    !Number.isInteger(options.seed)
  ) {
    console.error(
      "usage: validate-knowledge-int8.mjs <project-knowledge.db> [--queries N=500] [--k 10,30] [--seed S=1] [--json]"
    );
    process.exit(1);
  }
  options.ks = [...new Set([...options.ks, THRESHOLDS.overlapK])].sort((a, b) => a - b);
  return options;
}

const options = parseArgs(process.argv.slice(2));
if (!fs.existsSync(options.dbPath)) {
  console.error(`${options.dbPath} does not exist`);
  process.exit(1);
}
if (!fs.existsSync(MODULE)) {
  console.error(`${fileURLToPath(MODULE)} is missing — run: npm run build -w @mokun/runtime`);
  process.exit(1);
}
const codec = await import(MODULE.href);
const log = (line) => process.stderr.write(`${line}\n`);

// ---- load -------------------------------------------------------------------

/** A stored vector as Float32: the v5 BLOB, or the v4 JSON text; null when malformed. */
function storedVector(row) {
  if (row.vector !== undefined) return codec.decodeVector(row.vector);
  try {
    const values = JSON.parse(row.vector_json);
    return Array.isArray(values) ? Float32Array.from(values) : null;
  } catch {
    return null;
  }
}

function loadVectors(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const models = db
      .prepare(
        "SELECT model, dimensions, COUNT(*) AS rows FROM project_knowledge_embeddings GROUP BY model, dimensions ORDER BY rows DESC"
      )
      .all();
    if (models.length === 0) throw new Error("project_knowledge_embeddings holds no vectors");
    const { model, dimensions, rows } = models[0];
    const matrix = new Float32Array(rows * dimensions);
    let count = 0;
    let malformed = 0;
    const columns = db.prepare("PRAGMA table_info(project_knowledge_embeddings)").all();
    const column = columns.some((entry) => entry.name === "vector") ? "vector" : "vector_json";
    const select = db.prepare(
      `SELECT ${column} FROM project_knowledge_embeddings WHERE model = ? AND dimensions = ?`
    );
    for (const row of select.iterate(model, dimensions)) {
      const vector = storedVector(row);
      if (!vector || vector.length !== dimensions || count >= rows) {
        malformed++;
        continue;
      }
      matrix.set(vector, count * dimensions);
      count++;
    }
    return {
      model,
      dimensions,
      count,
      malformed,
      otherModels: models.slice(1),
      matrix: matrix.subarray(0, count * dimensions)
    };
  } finally {
    db.close();
  }
}

// ---- variants ---------------------------------------------------------------

/** Every variant scores `cos(query, stored doc)` for all docs into `out` — norms come from the stored values, so Δcos is the quantization error alone. */
function floatVariant(matrix, dimensions) {
  const count = matrix.length / dimensions;
  const invNorm = new Float64Array(count);
  for (let d = 0; d < count; d++) {
    let sum = 0;
    for (let i = d * dimensions, end = i + dimensions; i < end; i++) sum += matrix[i] * matrix[i];
    invNorm[d] = sum > 0 ? 1 / Math.sqrt(sum) : 0;
  }
  return (query, invQuery, out) => {
    for (let d = 0; d < count; d++) {
      const offset = d * dimensions;
      let dot = 0;
      for (let i = 0; i < dimensions; i++) dot += query[i] * matrix[offset + i];
      out[d] = dot * invNorm[d] * invQuery;
    }
  };
}

function int8Variant(source, dimensions) {
  const count = source.length / dimensions;
  const codes = new Int8Array(count * dimensions);
  const scales = new Float64Array(count);
  const invNorm = new Float64Array(count);
  for (let d = 0; d < count; d++) {
    const blob = codec.encodeInt8Vector(source.subarray(d * dimensions, (d + 1) * dimensions));
    const stored = codec.decodeInt8Vector(blob);
    codes.set(stored.codes, d * dimensions);
    scales[d] = stored.scale;
    let sum = 0;
    for (let i = 0; i < dimensions; i++) sum += stored.codes[i] * stored.codes[i];
    invNorm[d] = sum > 0 ? 1 / (stored.scale * Math.sqrt(sum)) : 0;
  }
  return (query, invQuery, out) => {
    for (let d = 0; d < count; d++) {
      out[d] = codec.dotFloatInt8(query, codes, scales[d], d * dimensions) * invNorm[d] * invQuery;
    }
  };
}

/** Half precision is decoded to Float32 up front: scoring then costs what Float32 does, and only the stored precision differs. */
function float16Variant(source, dimensions) {
  const count = source.length / dimensions;
  const decoded = new Float32Array(source.length);
  for (let d = 0; d < count; d++) {
    const blob = codec.encodeFloat16Vector(source.subarray(d * dimensions, (d + 1) * dimensions));
    decoded.set(codec.decodeFloat16Vector(blob), d * dimensions);
  }
  return floatVariant(decoded, dimensions);
}

// ---- ranking ----------------------------------------------------------------

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function sampleIndices(count, wanted, seed) {
  const random = seededRandom(seed);
  const pool = Int32Array.from({ length: count }, (_, i) => i);
  for (let i = 0; i < wanted; i++) {
    const j = i + Math.floor(random() * (count - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.subarray(0, wanted);
}

/** Best `limit` indices by score, ties to the lower index; a worse-than-all `-Infinity` (the query itself) never enters. */
function topIndices(scores, limit) {
  const indices = new Int32Array(limit);
  const values = new Float64Array(limit);
  let size = 0;
  for (let d = 0; d < scores.length; d++) {
    const score = scores[d];
    if (score === -Infinity || (size === limit && score <= values[size - 1])) continue;
    let at = size < limit ? size++ : limit - 1;
    while (at > 0 && values[at - 1] < score) {
      values[at] = values[at - 1];
      indices[at] = indices[at - 1];
      at--;
    }
    values[at] = score;
    indices[at] = d;
  }
  return indices.subarray(0, size);
}

function rankOf(scores, doc) {
  const target = scores[doc];
  let rank = 1;
  for (let d = 0; d < scores.length; d++) {
    if (scores[d] > target || (scores[d] === target && d < doc)) rank++;
  }
  return rank;
}

function overlap(a, b, k) {
  const wanted = new Set(Array.from(a.subarray(0, k)));
  let shared = 0;
  for (let i = 0; i < k && i < b.length; i++) if (wanted.has(b[i])) shared++;
  return shared / k;
}

// ---- statistics -------------------------------------------------------------

const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
function percentile(values, p) {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
}
const summarize = (values) => ({
  mean: mean(values),
  p5: percentile(values, 0.05),
  min: Math.min(...values)
});

function evaluate({ matrix, dimensions, count }, variants, queryIndices, ks) {
  const kMax = ks[ks.length - 1];
  const topK = THRESHOLDS.overlapK;
  const scoreBuffers = {};
  const results = {};
  for (const name of ["float32", ...Object.keys(variants)]) {
    scoreBuffers[name] = new Float64Array(count);
  }
  for (const name of Object.keys(variants)) {
    results[name] = {
      top1: [],
      overlap: Object.fromEntries(ks.map((k) => [k, []])),
      dcosTop10: [],
      dcosAllSum: 0,
      dcosMax: 0,
      displacement: [],
      outsideTop10: 0
    };
  }
  const started = performance.now();
  const reference = floatVariant(matrix, dimensions);
  let done = 0;
  for (const q of queryIndices) {
    const query = matrix.subarray(q * dimensions, (q + 1) * dimensions);
    let norm = 0;
    for (let i = 0; i < dimensions; i++) norm += query[i] * query[i];
    const invQuery = norm > 0 ? 1 / Math.sqrt(norm) : 0;

    reference(query, invQuery, scoreBuffers.float32);
    scoreBuffers.float32[q] = -Infinity;
    const exact = topIndices(scoreBuffers.float32, kMax);

    for (const [name, score] of Object.entries(variants)) {
      const scores = scoreBuffers[name];
      score(query, invQuery, scores);
      scores[q] = -Infinity;
      const ranked = topIndices(scores, kMax);
      const result = results[name];
      result.top1.push(ranked[0] === exact[0] ? 1 : 0);
      for (const k of ks) result.overlap[k].push(overlap(exact, ranked, k));
      let top10Delta = 0;
      for (let d = 0; d < count; d++) {
        if (d === q) continue;
        const delta = Math.abs(scores[d] - scoreBuffers.float32[d]);
        result.dcosAllSum += delta;
        if (delta > result.dcosMax) result.dcosMax = delta;
      }
      for (let i = 0; i < topK; i++) {
        top10Delta += Math.abs(scores[exact[i]] - scoreBuffers.float32[exact[i]]);
        const rank = rankOf(scores, exact[i]);
        result.displacement.push(rank - (i + 1));
        if (rank > topK) result.outsideTop10++;
      }
      result.dcosTop10.push(top10Delta / topK);
    }
    done++;
    if (done === 3 || done % Math.max(1, Math.floor(queryIndices.length / 10)) === 0) {
      const elapsed = (performance.now() - started) / 1000;
      const eta = (elapsed / done) * (queryIndices.length - done);
      log(
        `  ${done}/${queryIndices.length} queries, ${elapsed.toFixed(0)} s elapsed, ~${eta.toFixed(0)} s left`
      );
    }
  }
  const queries = queryIndices.length;
  return Object.fromEntries(
    Object.entries(results).map(([name, r]) => [
      name,
      {
        top1Agreement: mean(r.top1),
        overlap: Object.fromEntries(ks.map((k) => [k, summarize(r.overlap[k])])),
        meanAbsDeltaCosTop10: mean(r.dcosTop10),
        meanAbsDeltaCosAll: r.dcosAllSum / (queries * (count - 1)),
        maxAbsDeltaCos: r.dcosMax,
        rankDisplacementOfFloat32Top10: {
          mean: mean(r.displacement),
          p95: percentile(r.displacement, 0.95),
          max: Math.max(...r.displacement),
          shareOutsideTop10: r.outsideTop10 / r.displacement.length
        }
      }
    ])
  );
}

function passes(metrics) {
  const k10 = metrics.overlap[THRESHOLDS.overlapK];
  return k10.mean >= THRESHOLDS.meanOverlap && k10.p5 >= THRESHOLDS.p5Overlap;
}

function verdictOf(results) {
  if (passes(results.int8)) return "int8 OK";
  if (passes(results.float16)) return "float16 OK (int8 loses too much ranking)";
  return "keep Float32 (neither int8 nor float16 meets the threshold)";
}

function footprint(count, dimensions) {
  const perRow = { float32: 4 * dimensions, float16: 2 * dimensions, int8: 4 + dimensions };
  return Object.fromEntries(
    Object.entries(perRow).map(([name, bytes]) => [
      name,
      { bytesPerRow: bytes, totalBytes: bytes * count }
    ])
  );
}

// ---- run --------------------------------------------------------------------

log(`loading ${options.dbPath} ...`);
const loadStart = performance.now();
const data = loadVectors(options.dbPath);
const { dimensions, count } = data;
if (count < Math.max(...options.ks) + 2) {
  console.error(`only ${count} vectors of the dominant model — too few to rank`);
  process.exit(1);
}
const queries = Math.min(options.queries, count);
log(
  `  ${count} x ${dimensions} (${data.model}) in ${((performance.now() - loadStart) / 1000).toFixed(1)} s; building quantized copies ...`
);
const variants = {
  int8: int8Variant(data.matrix, dimensions),
  float16: float16Variant(data.matrix, dimensions)
};
log(`scoring ${queries} queries x ${count} vectors x 3 variants ...`);
const runStart = performance.now();
const results = evaluate(data, variants, sampleIndices(count, queries, options.seed), options.ks);
const seconds = (performance.now() - runStart) / 1000;
const report = {
  db: options.dbPath,
  model: data.model,
  dimensions,
  vectors: count,
  malformedRows: data.malformed,
  otherModelsSkipped: data.otherModels,
  queries,
  seed: options.seed,
  thresholds: THRESHOLDS,
  seconds,
  footprint: footprint(count, dimensions),
  results,
  verdict: verdictOf(results)
};

if (options.json) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

const MIB = 1024 * 1024;
const pct = (x) => (x * 100).toFixed(1).padStart(5) + "%";
const fixed = (x, digits = 3) => x.toFixed(digits);
console.log(`DB: ${options.dbPath}`);
console.log(
  `model ${data.model}, ${dimensions} dims, ${count.toLocaleString("en-US")} vectors` +
    (data.malformed ? ` (${data.malformed} malformed rows skipped)` : "") +
    (data.otherModels.length
      ? `; skipped other models: ${data.otherModels.map((m) => `${m.model} (${m.rows})`).join(", ")}`
      : "")
);
console.log(
  `${queries} sampled queries (seed ${options.seed}), brute force in ${seconds.toFixed(1)} s\n`
);

console.log("Payload per row / for all rows (page overhead not included)");
for (const [name, f] of Object.entries(report.footprint)) {
  console.log(
    `  ${name.padEnd(8)} ${String(f.bytesPerRow).padStart(5)} B   ${(f.totalBytes / MIB).toFixed(1).padStart(8)} MiB`
  );
}

for (const [name, r] of Object.entries(results)) {
  console.log(`\n${name} vs Float32`);
  console.log(`  top-1 agreement        ${pct(r.top1Agreement)}`);
  for (const [k, o] of Object.entries(r.overlap)) {
    console.log(
      `  top-${k} overlap          mean ${fixed(o.mean)}   p5 ${fixed(o.p5)}   min ${fixed(o.min)}`
    );
  }
  console.log(
    `  |Δcos|                 top-10 mean ${r.meanAbsDeltaCosTop10.toExponential(2)}   all-pairs mean ${r.meanAbsDeltaCosAll.toExponential(2)}   max ${r.maxAbsDeltaCos.toExponential(2)}`
  );
  const rk = r.rankDisplacementOfFloat32Top10;
  console.log(
    `  rank displacement of the Float32 top-10   mean ${fixed(rk.mean, 2)}   p95 ${rk.p95}   max ${rk.max}   pushed out of the top-10 ${pct(rk.shareOutsideTop10)}`
  );
}

console.log(
  `\nThreshold: top-${THRESHOLDS.overlapK} overlap mean >= ${THRESHOLDS.meanOverlap} and p5 >= ${THRESHOLDS.p5Overlap}`
);
console.log(`Verdict: ${report.verdict}`);
console.log(
  '\nCaveat: queries are stored document vectors, not query-prompt embeddings (doc->doc neighbourhoods; real searches embed the query with the "query" prompt).'
);
