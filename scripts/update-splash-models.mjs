/**
 * Refresh what Mokun knows about Splash
 * (`packages/runtime/src/local-engine/splash-models.json`): which models it
 * runs and which Macs it runs on, read from the files of its newest release.
 *
 * Splash runs a few model families and tells them apart by their sizes, never
 * by a name, so the shape of each is kept. A shape comes from the header of the
 * family's GGUF where the release has one, else from its draft model's config,
 * which states the shape of the model it helps.
 *
 * CLI: node scripts/update-splash-models.mjs [<tag>]   (GITHUB_TOKEN optional)
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "packages/runtime/src/local-engine/splash-models.json");
const REPO = "incoai/splash";
const CONFIGS = "dev/tests/fixtures/model-configs/";

/** The GGUF architectures in Splash's own table (`install/gguf.py`). */
export function readArchitectures(source) {
  const table = /^ARCHITECTURES = \{\n([\s\S]*?)^\}/m.exec(source)?.[1] ?? "";
  const names = [...table.matchAll(/^ {4}"([^"]+)": Architecture\(/gm)].map(([, name]) => name);
  if (names.length === 0) throw new Error("no architectures found in install/gguf.py");
  return names.sort();
}

/** "for an Apple M3 or newer on macOS 26.4 or later" of the README. */
export function readRequirements(readme) {
  const found = /Apple M(\d+) or newer on macOS (\d+(?:\.\d+)*) or later/.exec(
    readme.replace(/\s+/g, " ")
  );
  if (!found) throw new Error("the README no longer names the chip and the macOS version");
  return { appleChip: Number(found[1]), macOS: found[2] };
}

/** Width and layers of a family; null when neither file states both. */
export function readShape(ggufMetadata, draftConfig) {
  const architecture = ggufMetadata?.["general.architecture"];
  if (architecture) {
    const layers =
      ggufMetadata[`${architecture}.block_count`] -
      (ggufMetadata[`${architecture}.nextn_predict_layers`] ?? 0);
    const width = ggufMetadata[`${architecture}.embedding_length`];
    if (width > 0 && layers > 0) return { width, layers };
  }
  const { hidden_size: width, num_target_layers: layers } = draftConfig ?? {};
  return width > 0 && layers > 0 ? { width, layers } : null;
}

const headers = process.env.GITHUB_TOKEN
  ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
  : {};

async function get(url) {
  const response = await fetch(url, url.startsWith("https://api.github.com/") ? { headers } : {});
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response;
}

async function main(wanted) {
  const api = `https://api.github.com/repos/${REPO}`;
  const tag = wanted ?? (await (await get(`${api}/releases/latest`)).json()).tag_name;
  const { tree, truncated } = await (await get(`${api}/git/trees/${tag}?recursive=1`)).json();
  if (truncated) throw new Error("GitHub listed only a part of the release's files");
  const files = new Set(tree.map((entry) => entry.path));
  const read = async (file) =>
    files.has(file)
      ? (await get(`https://raw.githubusercontent.com/${REPO}/${tag}/${file}`)).text()
      : undefined;
  const json = async (file) => JSON.parse((await read(file)) ?? "null");
  const names = [...files]
    .filter((file) => file.startsWith(CONFIGS) && file.endsWith("/draft/config.json"))
    .map((file) => file.slice(CONFIGS.length, -"/draft/config.json".length));
  if (names.length === 0) throw new Error(`no model families found under ${CONFIGS}`);
  const families = await Promise.all(
    names.sort().map(async (name) => {
      const shape = readShape(
        await json(`${CONFIGS}${name}/gguf-metadata.json`),
        await json(`${CONFIGS}${name}/draft/config.json`)
      );
      if (!shape) throw new Error(`${name}: neither file states its width and layers`);
      return { name, ...shape };
    })
  );
  const facts = {
    release: tag,
    requires: readRequirements((await read("README.md")) ?? ""),
    architectures: readArchitectures((await read("install/gguf.py")) ?? ""),
    families
  };
  await writeFile(OUT, `${JSON.stringify(facts, null, 2)}\n`);
  console.log(`Splash ${tag}: ${families.length} model families`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(process.argv[2]);
}
