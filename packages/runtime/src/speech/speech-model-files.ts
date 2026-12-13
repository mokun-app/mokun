/**
 * The speech model files a paired phone downloads once and synthesizes with on-device. The
 * catalog lists every complete engine folder (`speech-model-paths.ts` decides which) with the
 * size and sha256 of each file; only names the catalog lists are ever served, so no request
 * path reaches the disk. A file's digest is computed once per (path, size, mtime) by streaming.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { resolveSpeechModelDir } from "./speech-model-paths.js";
import type { SpeechEngineId } from "./speech-types.js";

const ENGINES: readonly SpeechEngineId[] = ["supertonic", "kokoro-zh"];
/** The staging script's marker; names the files it staged and the pinned digests they came from. */
const STAGE_MARKER = ".speech-stage.json";
/** Files of a staged folder that synthesis never reads. */
const NOT_SERVED = new Set(["README.md", STAGE_MARKER]);

export interface SpeechModelFile {
  name: string;
  size: number;
}

export interface SpeechModelManifestFile extends SpeechModelFile {
  sha256: string;
}

export interface SpeechModelEngine<F = SpeechModelManifestFile> {
  id: SpeechEngineId;
  version: string;
  files: F[];
}

export interface SpeechModelCatalog {
  /** Complete engines with digests (hashes lazily on first use). */
  manifest(): Promise<{ engines: SpeechModelEngine[] }>;
  /** The file a request names, or `null` when it is not in the catalog. */
  resolveFile(engine: string, relPath: string): Promise<{ absPath: string; size: number } | null>;
}

interface SpeechModelCatalogOptions {
  env?: NodeJS.ProcessEnv;
  /** Test seam; production streams the file through sha256. */
  hashFile?: (absPath: string) => Promise<string>;
}

function sha256Of(absPath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(absPath)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

async function walk(dir: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? walk(path.join(dir, entry.name), `${prefix}${entry.name}/`)
        : entry.isFile()
          ? [`${prefix}${entry.name}`]
          : []
    )
  );
  return nested.flat();
}

/** The staging marker's stamp as text, or `null` for a folder placed by hand. */
async function stampOf(dir: string): Promise<string | null> {
  try {
    const marker: unknown = JSON.parse(await readFile(path.join(dir, STAGE_MARKER), "utf8"));
    const stamp = (marker as { stamp?: unknown }).stamp;
    return stamp === undefined ? null : JSON.stringify(stamp);
  } catch (error) {
    noteSuppressedError("speech-model-files.stamp", error, "probe");
    return null;
  }
}

/** Whether `abs` still lies inside `root` after symlinks are resolved. */
async function isInside(root: string, abs: string): Promise<boolean> {
  try {
    const relative = path.relative(await realpath(root), await realpath(abs));
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
  } catch (error) {
    noteSuppressedError("speech-model-files.inside", error, "probe");
    return false;
  }
}

type StagedFile = SpeechModelFile & { absPath: string; mtimeMs: number };

async function listEngine(dir: string): Promise<{ files: StagedFile[]; stamp: string | null }> {
  const files: StagedFile[] = [];
  for (const name of (await walk(dir)).sort()) {
    if (NOT_SERVED.has(name)) continue;
    const absPath = path.join(dir, ...name.split("/"));
    if (!(await isInside(dir, absPath))) continue;
    const info = await stat(absPath);
    files.push({ name, size: info.size, absPath, mtimeMs: info.mtimeMs });
  }
  return { files, stamp: await stampOf(dir) };
}

export function createSpeechModelCatalog(
  options: SpeechModelCatalogOptions = {}
): SpeechModelCatalog {
  const env = options.env ?? process.env;
  const hashFile = options.hashFile ?? sha256Of;
  const digests = new Map<string, Promise<string>>();

  const digestOf = (file: { absPath: string; size: number; mtimeMs: number }): Promise<string> => {
    const key = `${file.absPath}|${file.size}|${file.mtimeMs}`;
    let digest = digests.get(key);
    if (!digest) {
      digest = hashFile(file.absPath);
      digests.set(key, digest);
      digest.catch((error: unknown) => {
        digests.delete(key);
        noteSuppressedError("speech-model-files.digest", error, "best-effort");
      });
    }
    return digest;
  };

  const engineDirs = (): Array<{ id: SpeechEngineId; dir: string }> =>
    ENGINES.flatMap((id) => {
      const dir = resolveSpeechModelDir(id, env);
      return dir ? [{ id, dir }] : [];
    });

  return {
    async manifest() {
      const engines: SpeechModelEngine[] = [];
      for (const { id, dir } of engineDirs()) {
        const { files, stamp } = await listEngine(dir);
        const manifestFiles: SpeechModelManifestFile[] = [];
        for (const file of files) {
          manifestFiles.push({
            name: file.name,
            size: file.size,
            sha256: await digestOf(file)
          });
        }
        // The pinned stamp changes with the staged bytes; a hand-placed folder is told apart by its digests.
        const identity =
          stamp ??
          manifestFiles.map((file) => `${file.name}:${file.size}:${file.sha256}`).join("\n");
        engines.push({
          id,
          version: createHash("sha256").update(identity).digest("hex").slice(0, 16),
          files: manifestFiles
        });
      }
      return { engines };
    },

    async resolveFile(engine, relPath) {
      const found = engineDirs().find((candidate) => candidate.id === engine);
      if (!found) return null;
      const { files } = await listEngine(found.dir);
      const file = files.find((candidate) => candidate.name === relPath);
      return file ? { absPath: file.absPath, size: file.size } : null;
    }
  };
}

let shared: SpeechModelCatalog | undefined;

/** The process-wide catalog: its digest cache outlives requests. */
export function speechModelCatalog(): SpeechModelCatalog {
  shared ??= createSpeechModelCatalog();
  return shared;
}
