/**
 * How models lie in a folder. Mokun and LM Studio keep `<owner>/<repo>`,
 * Hugging Face its cache; a folder of the user's may hold any of these, or the
 * model files themselves, side by side.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { isVersionFolder, looseModelName, type LooseName } from "./gguf-files.js";
import type { ModelRoot } from "./model-roots.js";

/** Where the files of a repository are. */
export interface RepoFolder {
  /** `owner/repo`; without an owner where only file names say what a model is. */
  repo: string;
  dir: string;
  /** Names of its files where the folder holds other models too; otherwise all below it are its own. */
  files?: string[];
}

export function readText(file: string): string | undefined {
  try {
    return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined;
  } catch (error) {
    noteSuppressedError("model-layout.read", error, "probe");
    return undefined;
  }
}

/** Whether everything of the user lies in the folder: too much to look through for models. */
export function holdsHome(dir: string, home = os.homedir()): boolean {
  const way = path.relative(path.resolve(dir), home);
  return way === "" || !(way.startsWith("..") || path.isAbsolute(way));
}

interface Listing {
  folders: string[];
  models: string[];
}

function leadsHome(link: string): boolean {
  try {
    return holdsHome(realpathSync(link));
  } catch (error) {
    noteSuppressedError("model-layout.link", error, "probe");
    return true;
  }
}

/** What lies in a folder; nothing when it is not there (a drive that is not connected). */
async function listing(dir: string): Promise<Listing> {
  const found: Listing = { folders: [], models: [] };
  try {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      if (/\.gguf$/i.test(entry.name)) found.models.push(entry.name);
      else if (entry.isDirectory()) found.folders.push(entry.name);
      else if (entry.isSymbolicLink() && !leadsHome(path.join(dir, entry.name))) {
        found.folders.push(entry.name);
      }
    }
  } catch (error) {
    noteSuppressedError("model-layout.folder", error, "probe");
  }
  return found;
}

const HUB_CACHE_FOLDER = /^models--([^-].*?)--(.+)$/;

/** `models--owner--repo/snapshots/<commit>/…`, the commit named by `refs/main`. */
async function hubCacheRepo(dir: string, name: string): Promise<RepoFolder[]> {
  const match = HUB_CACHE_FOLDER.exec(name);
  if (!match) return [];
  const snapshots = path.join(dir, name, "snapshots");
  const commit =
    readText(path.join(dir, name, "refs", "main")) || (await listing(snapshots)).folders.at(-1);
  return commit ? [{ repo: `${match[1]!}/${match[2]!}`, dir: path.join(snapshots, commit) }] : [];
}

/** Model files side by side, told apart by their names; a file that adds sight goes with the models it is named after. */
function looseRepos(dir: string, files: readonly string[]): RepoFolder[] {
  const models = new Map<string, RepoFolder & { files: string[] }>();
  const eyes: LooseName[] = [];
  for (const file of files) {
    const found = looseModelName(file);
    if (found?.projector) eyes.push(found);
    if (!found?.name || found.projector) continue;
    const key = found.name.toLowerCase();
    const model = models.get(key) ?? { repo: found.name, dir, files: [] };
    model.files.push(file);
    models.set(key, model);
  }
  for (const { name, file } of eyes) {
    for (const [key, model] of models) {
      if (name ? key.startsWith(name.toLowerCase()) : models.size === 1) model.files.push(file);
    }
  }
  return [...models.values()];
}

/** One step below the root: a repository of its own, an owner of several, or models side by side. */
async function reposBelow(root: ModelRoot, owner: string): Promise<RepoFolder[]> {
  const dir = path.join(root.dir, owner);
  const { folders, models } = await listing(dir);
  const repos = folders.map((repo) => ({ repo: `${owner}/${repo}`, dir: path.join(dir, repo) }));
  if (root.kind === "lmstudio") return repos;
  // Large models come with a folder per version.
  const inside = await Promise.all(folders.map((name) => listing(path.join(dir, name))));
  if (folders.some((name, at) => isVersionFolder(owner, name, inside[at]!.models))) {
    return [{ repo: owner, dir }];
  }
  return [...looseRepos(dir, models), ...repos];
}

/** The repositories below a root, or the one asked for. */
export async function repoFolders(root: ModelRoot, only?: string): Promise<RepoFolder[]> {
  if (holdsHome(root.dir)) return [];
  const { folders, models } = await listing(root.dir);
  const owner = only?.includes("/") ? only.slice(0, only.indexOf("/")) : undefined;
  const found = await Promise.all(
    folders.map((name) => {
      if (HUB_CACHE_FOLDER.test(name)) return hubCacheRepo(root.dir, name);
      if (root.kind === "huggingface" || (owner && name !== owner)) return [];
      return reposBelow(root, name);
    })
  );
  const loose = root.kind === "own" || root.kind === "folder" ? looseRepos(root.dir, models) : [];
  return [...loose, ...found.flat()].filter(({ repo }) => !only || repo === only);
}
