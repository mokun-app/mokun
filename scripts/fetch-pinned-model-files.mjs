/**
 * Downloads exactly the files a model pin lists (`fileDigests`) from the
 * pinned Hugging Face revision into a cache dir, so stage-model-assets.mjs can
 * stage them. Plain HTTPS, no library: a multimodal repo (EmbeddingGemma 2)
 * ships encoders the runtime never loads, and only the pinned set is fetched.
 * Run by the bundlers, not at app runtime.
 *
 * CLI: node scripts/fetch-pinned-model-files.mjs <ENV_PREFIX> <pin.json>
 * (stage-model-assets.mjs passes both; `<ENV_PREFIX>_REPO/_REVISION/_CACHE`
 * override the pin).
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const [prefix = "MOKUN_OCR", pinPath = "scripts/ocr-model-pin.json"] = process.argv.slice(2);
const pin = JSON.parse(readFileSync(pinPath, "utf8"));
const repo = process.env[`${prefix}_REPO`] || pin.repo;
const revision = process.env[`${prefix}_REVISION`] || pin.revision;
const cache = process.env[`${prefix}_CACHE`] || ".cache/pinned-model";
const dest = path.join(cache, repo, revision);

for (const rel of Object.keys(pin.fileDigests)) {
  const target = path.join(dest, rel);
  if (existsSync(target)) continue;
  mkdirSync(path.dirname(target), { recursive: true });
  const url = `https://huggingface.co/${repo}/resolve/${revision}/${rel}`;
  console.log(`  fetching ${rel}`);
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url}: HTTP ${response.status}`);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
}
console.log(`  ${repo}@${revision} in ${dest}`);
