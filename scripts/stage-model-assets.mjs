/**
 * Stage the bundled on-device models (EmbeddingGemma 2, Qwen3 reranker, PP-OCRv5) into a
 * runtime bundle's `models/` dir — the one owner for every product that ships
 * the runtime (macOS `bundle-runtime.sh`, Tauri `prepare-backend-sidecar.mjs`).
 *
 * The runtime resolves them from `$MOKUN_RESOURCES/runtime/models/<name>`
 * (`embeddings/create-local-extractor.ts`, `create-local-reranker.ts`).
 *
 * Each model's pin (`scripts/<label>-model-pin.json`) names repo + revision +
 * dtype and, in `fileDigests`, the exact file set to ship. Downloads go through
 * the model's fetcher into `.cache/`; staging copies only the
 * pinned files and a digest mismatch always fails (a changed upstream file
 * must never ship). A download failure fails only in `strict` mode — the macOS
 * bundle keeps its first-run-download fallback, release sidecars do not.
 *
 * CLI: node scripts/stage-model-assets.mjs <runtimeDest> [--strict]
 */

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { sha256File, verifyModelDigests } from "./lib/verify-model-digests.mjs";

export const MODEL_ASSETS = [
  {
    // Multimodal repo; the pinned set is the text graph only.
    label: "embedding",
    name: "embeddinggemma-2",
    pin: "scripts/embedding-model-pin.json",
    fetcher: "scripts/fetch-pinned-model-files.mjs",
    envPrefix: "MOKUN_EMBED",
    cache: ".cache/embedding-model"
  },
  {
    label: "reranker",
    name: "qwen3-reranker-0.6b",
    pin: "scripts/reranker-model-pin.json",
    fetcher: "scripts/fetch-reranker-model.mjs",
    envPrefix: "MOKUN_RERANKER",
    cache: ".cache/reranker-model"
  },
  {
    // Portable OCR tier (tools/document/ocr/ppocr.ts) — plain HTTPS fetch of the pinned files.
    label: "ocr",
    name: "ppocr-v5",
    pin: "scripts/ocr-model-pin.json",
    fetcher: "scripts/fetch-pinned-model-files.mjs",
    envPrefix: "MOKUN_OCR",
    cache: ".cache/ocr-model",
    probe: "detection/v5/det.onnx"
  }
];

/** ONNX basename transformers.js loads for a dtype (`q8` ships as `quantized`). */
export function onnxBasename(dtype) {
  return dtype === "q8" ? "model_quantized" : `model_${dtype}`;
}

/**
 * Files to stage for a pin: the pinned digest set when present, otherwise the
 * root JSON files plus the dtype's ONNX graph (+ external data) in `source`.
 */
export function resolveModelFileSet(pin, source) {
  const pinned = Object.keys(pin.fileDigests ?? {});
  if (pinned.length > 0) return pinned;
  const base = onnxBasename(pin.dtype || "q4");
  const rootJson = existsSync(source)
    ? readdirSync(source).filter((name) => name.endsWith(".json"))
    : [];
  return [
    ...rootJson,
    `onnx/${base}.onnx`,
    ...(existsSync(path.join(source, "onnx", `${base}.onnx_data`))
      ? [`onnx/${base}.onnx_data`]
      : [])
  ];
}

/** transformers.js (and the OCR fetcher) cache a non-`main` revision under `<repo>/<revision>/`. */
function resolveCacheSource(root, asset, pin) {
  const repoDir = path.join(root, asset.cache, pin.repo);
  const revisionDir = path.join(repoDir, pin.revision || "main");
  return existsSync(path.join(revisionDir, asset.probe ?? "config.json")) ? revisionDir : repoDir;
}

function cacheMatchesPin(source, pin) {
  const expected = pin.fileDigests ?? {};
  const files = Object.keys(expected);
  if (files.length === 0) return existsSync(path.join(source, "config.json"));
  return files.every((rel) => {
    const abs = path.join(source, rel);
    return existsSync(abs) && sha256File(abs) === expected[rel];
  });
}

function fetchModel(root, asset, pin) {
  execFileSync(process.execPath, [path.join(root, asset.fetcher), asset.envPrefix, asset.pin], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      [`${asset.envPrefix}_CACHE`]: path.join(root, asset.cache),
      [`${asset.envPrefix}_REPO`]: pin.repo,
      [`${asset.envPrefix}_REVISION`]: pin.revision || "main",
      [`${asset.envPrefix}_DTYPE`]: pin.dtype || "q4"
    }
  });
}

/**
 * Stage one model into `<runtimeDest>/models/<name>` and record its digests at
 * `<runtimeDest>/<label>-model-digests.json`.
 *
 * @returns {{ label: string, staged: boolean, reason?: string }}
 */
export function stageModelAsset({ root, runtimeDest, asset, strict = false, log = console.error }) {
  const pin = JSON.parse(readFileSync(path.join(root, asset.pin), "utf8"));
  const dest = path.join(runtimeDest, "models", asset.name);
  const digestFile = path.join(runtimeDest, `${asset.label}-model-digests.json`);

  let source = resolveCacheSource(root, asset, pin);
  if (!cacheMatchesPin(source, pin)) {
    log(
      `[models] fetching ${asset.label} ${pin.repo}@${pin.revision || "main"} (${pin.dtype || "q4"})`
    );
    try {
      fetchModel(root, asset, pin);
    } catch (error) {
      const reason = `download failed: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`;
      if (strict) throw new Error(`${asset.label} model ${reason}`);
      log(
        `[models] WARNING: ${asset.label} model ${reason} — the runtime downloads it on first use`
      );
      return { label: asset.label, staged: false, reason };
    }
    source = resolveCacheSource(root, asset, pin);
  }

  rmSync(dest, { recursive: true, force: true });
  const files = resolveModelFileSet(pin, source);
  const missing = files.filter((rel) => !existsSync(path.join(source, rel)));
  if (missing.length > 0) {
    const reason = `cache is missing ${missing.join(", ")}`;
    if (strict) throw new Error(`${asset.label} model ${reason}`);
    log(`[models] WARNING: ${asset.label} model ${reason} — the runtime downloads it on first use`);
    return { label: asset.label, staged: false, reason };
  }
  for (const rel of files) {
    const target = path.join(dest, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    cpSync(path.join(source, rel), target);
  }

  const result = verifyModelDigests({ pin, dest, outPath: digestFile });
  if (!result.ok) {
    rmSync(dest, { recursive: true, force: true });
    throw new Error(`${asset.label} model digest mismatch: ${result.mismatches.join(", ")}`);
  }
  log(
    result.pinned > 0
      ? `[models] ${asset.label} staged and verified (${result.pinned} pinned files)`
      : `[models] WARNING: ${asset.label} staged without pinned digests (${result.recorded} files recorded)`
  );
  return { label: asset.label, staged: true };
}

/** Stage every bundled model. */
export function stageModelAssets({ root, runtimeDest, strict = false, log = console.error }) {
  return MODEL_ASSETS.map((asset) => stageModelAsset({ root, runtimeDest, asset, strict, log }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const destArg = args.find((arg) => !arg.startsWith("--"));
  if (!destArg) {
    console.error("usage: stage-model-assets.mjs <runtimeDest> [--strict]");
    process.exit(1);
  }
  try {
    stageModelAssets({
      root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
      runtimeDest: path.resolve(destArg),
      strict: args.includes("--strict")
    });
  } catch (error) {
    console.error(`[models] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
