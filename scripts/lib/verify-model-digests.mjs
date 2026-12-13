/**
 * Verify a staged on-device model against its pin file and record digests.
 * The digest owner for every bundled model (EmbeddingGemma, reranker, PP-OCRv5);
 * called by scripts/stage-model-assets.mjs.
 *
 * CLI: node verify-model-digests.mjs <pin.json> <stagedModelDir> <out.json> <label>
 * Exits 1 when the pin lists digests and a staged file differs.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function walk(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(abs, base));
    else if (/\.(onnx|onnx_data|json)$/.test(ent.name)) {
      out.push(path.relative(base, abs).split(path.sep).join("/"));
    }
  }
  return out;
}

/**
 * Hash every model file under `dest` plus every pinned file (whatever its
 * extension — e.g. OCR `dict.txt`), compare against `pin.fileDigests` and
 * write the recorded digests to `outPath`.
 *
 * @returns {{ ok: boolean, mismatches: string[], recorded: number, pinned: number }}
 */
export function verifyModelDigests({ pin, dest, outPath }) {
  const expected = pin.fileDigests || {};
  const pinnedPresent = Object.keys(expected).filter((rel) => fs.existsSync(path.join(dest, rel)));
  const files = [...new Set([...walk(dest), ...pinnedPresent])];
  const digests = {};
  for (const rel of files) digests[rel] = sha256File(path.join(dest, rel));
  const mismatches =
    files.length === 0
      ? []
      : Object.entries(expected)
          .filter(([rel, want]) => digests[rel] !== want)
          .map(([rel]) => rel);
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        repo: pin.repo,
        revision: pin.revision || "main",
        dtype: pin.dtype || "q4",
        fileDigests: digests
      },
      null,
      2
    ) + "\n"
  );
  return {
    ok: mismatches.length === 0,
    mismatches,
    recorded: files.length,
    pinned: Object.keys(expected).length
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [pinPath, dest, outPath, label = "model"] = process.argv.slice(2);
  const pin = JSON.parse(fs.readFileSync(pinPath, "utf8"));
  const result = verifyModelDigests({ pin, dest, outPath });
  for (const rel of result.mismatches) console.error(`  ✗ ${label} digest mismatch for ${rel}`);
  if (!result.ok) process.exit(1);
  if (result.recorded === 0) console.log(`  ⚠ ${label} missing — nothing to verify`);
  else if (result.pinned > 0) console.log(`  ${label} digests verified (${result.pinned} files)`);
  else console.log(`  ${label} digests recorded (${result.recorded} files; pin fileDigests empty)`);
}
