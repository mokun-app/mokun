import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { ComponentInput } from "../design-system-components.js";

/**
 * The files a code component was built from and what they held. A component
 * is built from its own module and from every local module and stylesheet the
 * bundler reached from it (`bundle.ts`); the catalog records each with a
 * content hash, and the component is stale when any of them differs now.
 */

/** The digest of a file that is gone. */
export const GONE = "gone";

/** Hex digest prefix of a file's bytes; null when it is not a readable file. */
export function hashFile(abs: string): string | null {
  try {
    if (!statSync(abs, { throwIfNoEntry: false })?.isFile()) return null;
    return createHash("sha256").update(readFileSync(abs)).digest("hex").slice(0, 16);
  } catch (error) {
    noteSuppressedError("design-code-components.hash", error, "probe");
    return null;
  }
}

const fileOf = (root: string, rel: string): string => path.join(root, ...rel.split("/"));

/** `files` (relative to `root`) with the hashes they have now; a file that is gone is left out. */
export function readInputs(
  root: string,
  files: readonly string[],
  cache: Map<string, string | null> = new Map()
): ComponentInput[] {
  return files.flatMap((file): ComponentInput[] => {
    if (!cache.has(file)) cache.set(file, hashFile(fileOf(root, file)));
    const hash = cache.get(file);
    return hash ? [{ file, hash }] : [];
  });
}

const filesOf = (source: string, recorded: readonly ComponentInput[] | undefined): string[] => [
  source,
  ...(recorded ?? []).map((input) => input.file).filter((file) => file !== source)
];

/** One digest over the inputs' paths and hashes: the source's own hash when the source is the only input; `GONE` when the source is. */
function combine(files: readonly string[], hashes: ReadonlyArray<string | null>): string {
  if (hashes[0] === null || hashes[0] === undefined) return GONE;
  if (files.length === 1) return hashes[0];
  const digest = createHash("sha256");
  for (const [at, file] of files.entries()) digest.update(`${file}\0${hashes[at] ?? GONE}\n`);
  return digest.digest("hex").slice(0, 16);
}

/** The digest of a component's inputs as they are on disk now (an input that is gone counts as such). */
export function inputsDigest(
  root: string,
  source: string,
  recorded: readonly ComponentInput[] | undefined
): string {
  const files = filesOf(source, recorded);
  return combine(
    files,
    files.map((file) => hashFile(fileOf(root, file)))
  );
}

/** The digest of the inputs as the catalog recorded them when the snippet was built; null when it recorded none for the source. */
export function recordedDigest(
  source: string,
  recorded: readonly ComponentInput[] | undefined
): string | null {
  if (!recorded?.some((input) => input.file === source)) return null;
  const files = filesOf(source, recorded);
  const byFile = new Map(recorded.map((input) => [input.file, input.hash]));
  return combine(
    files,
    files.map((file) => byFile.get(file) ?? null)
  );
}

/** Every file the catalog's inputs name, without repeats: what a change feed has to watch. */
export function inputFiles(
  entries: ReadonlyArray<{ source?: string; inputs?: readonly ComponentInput[] }>
): string[] {
  return [
    ...new Set(
      entries.flatMap((entry) => [
        ...(entry.source ? [entry.source] : []),
        ...(entry.inputs ?? []).map((input) => input.file)
      ])
    )
  ];
}
