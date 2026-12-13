/**
 * Rewrite `fileDigests` of `scripts/design-pack-pin.json` from the pinned
 * upstream revisions: lists each source's git tree, keeps the files the
 * selection names (`packSelection`), downloads them into the stager's cache and
 * records their sha256. Run after editing the selection or bumping a revision;
 * review the diff like any dependency bump.
 *
 * CLI: node scripts/update-design-pack-pin.mjs   (GITHUB_TOKEN optional)
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DESIGN_PACK_PIN,
  isSelected,
  packFileKey,
  packSelection,
  sha256Buffer
} from "./stage-design-pack.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pinPath = path.join(root, DESIGN_PACK_PIN);
const pin = JSON.parse(readFileSync(pinPath, "utf8"));
const headers = process.env.GITHUB_TOKEN
  ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
  : {};

async function listTree(source) {
  const url = `https://api.github.com/repos/${source.repo}/git/trees/${source.revision}?recursive=1`;
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const tree = await response.json();
  if (tree.truncated) throw new Error(`${source.repo}: tree listing truncated`);
  return tree.tree.filter((entry) => entry.type === "blob").map((entry) => entry.path);
}

const selection = packSelection(pin);
const digests = {};
for (const [name, source] of Object.entries(pin.sources)) {
  const files = (await listTree(source)).filter((rel) => isSelected(selection, name, rel));
  for (const rel of files) {
    const url = `https://raw.githubusercontent.com/${source.repo}/${source.revision}/${rel}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    digests[packFileKey(name, rel)] = sha256Buffer(Buffer.from(await response.arrayBuffer()));
  }
  console.log(`[design-pack] ${name}: ${files.length} files`);
}

const missing = selection.filter(
  (entry) => entry.file && !Object.hasOwn(digests, packFileKey(entry.source, entry.file))
);
if (missing.length > 0) {
  throw new Error(`selected files not in the tree: ${missing.map((m) => m.file).join(", ")}`);
}
pin.fileDigests = Object.fromEntries(
  Object.entries(digests).sort(([a], [b]) => a.localeCompare(b))
);
writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
console.log(`[design-pack] pinned ${Object.keys(digests).length} files in ${DESIGN_PACK_PIN}`);
