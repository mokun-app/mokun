/**
 * Folders that hold downloaded models: Mokun's own, and those of other apps
 * on this computer, which are read and never changed.
 */

import { existsSync, readFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import type { LocalEngineSettings } from "./local-engine-settings.js";

export type ModelRootKind = "own" | "lmstudio" | "huggingface";

export interface ModelRoot {
  kind: ModelRootKind;
  dir: string;
}

/** A repository's folder below a root. */
export interface RepoFolder {
  repo: string;
  dir: string;
}

export function ownModelsDir(settings: LocalEngineSettings = {}, home = os.homedir()): string {
  return settings.modelsDir?.trim() || path.join(home, ".mokun", "local-models");
}

function readText(file: string): string | undefined {
  try {
    return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined;
  } catch (error) {
    noteSuppressedError("model-roots.read", error, "probe");
    return undefined;
  }
}

function lmStudioModelsDir(home: string): string {
  const base = readText(path.join(home, ".lmstudio-home-pointer")) || path.join(home, ".lmstudio");
  try {
    const settings: unknown = JSON.parse(readText(path.join(base, "settings.json")) || "{}");
    const chosen = asNonEmptyString(asRecord(settings)?.downloadsFolder);
    if (chosen) return chosen;
  } catch (error) {
    noteSuppressedError("model-roots.lmstudio", error, "probe");
  }
  return path.join(base, "models");
}

function huggingFaceCacheDir(home: string, env: NodeJS.ProcessEnv): string {
  if (env.HF_HUB_CACHE) return env.HF_HUB_CACHE;
  return path.join(env.HF_HOME || path.join(home, ".cache", "huggingface"), "hub");
}

/** Folders of other apps that exist here. */
export function otherAppsRoots(
  home = os.homedir(),
  env: NodeJS.ProcessEnv = process.env
): ModelRoot[] {
  const roots: ModelRoot[] = [
    { kind: "lmstudio", dir: lmStudioModelsDir(home) },
    { kind: "huggingface", dir: huggingFaceCacheDir(home, env) }
  ];
  return roots.filter((root) => existsSync(root.dir));
}

/**
 * Mokun's own folders first: a model that is in both counts as Mokun's. What
 * is in the standard folder stays usable after another one was chosen.
 */
export function modelRoots(settings: LocalEngineSettings = {}, home = os.homedir()): ModelRoot[] {
  const own = new Set([ownModelsDir(settings, home), ownModelsDir({}, home)]);
  return [
    ...[...own].map((dir): ModelRoot => ({ kind: "own", dir })),
    ...(settings.useOtherAppsModels ? otherAppsRoots(home) : [])
  ];
}

/** Entries of a folder; none when it is not there (a drive that is not connected). */
async function foldersIn(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter(
        (entry) => !entry.name.startsWith(".") && (entry.isDirectory() || entry.isSymbolicLink())
      )
      .map((entry) => entry.name);
  } catch (error) {
    noteSuppressedError("model-roots.folders", error, "probe");
    return [];
  }
}

const HUB_CACHE_FOLDER = /^models--([^-].*?)--(.+)$/;

/** Hugging Face's cache: `models--owner--repo/snapshots/<commit>/…`, the commit named by `refs/main`. */
async function hubCacheRepos(dir: string): Promise<RepoFolder[]> {
  const names = await foldersIn(dir);
  const found = await Promise.all(
    names.map(async (name): Promise<RepoFolder[]> => {
      const match = HUB_CACHE_FOLDER.exec(name);
      if (!match) return [];
      const commit =
        readText(path.join(dir, name, "refs", "main")) ||
        (await foldersIn(path.join(dir, name, "snapshots"))).at(-1);
      if (!commit) return [];
      return [
        { repo: `${match[1]!}/${match[2]!}`, dir: path.join(dir, name, "snapshots", commit) }
      ];
    })
  );
  return found.flat();
}

/** The repositories below a root, laid out as `<owner>/<repo>` (Mokun, LM Studio) or as Hugging Face's cache. */
export async function repoFolders(root: ModelRoot): Promise<RepoFolder[]> {
  if (root.kind === "huggingface") return hubCacheRepos(root.dir);
  const owners = await foldersIn(root.dir);
  const repos = await Promise.all(
    owners.map(async (owner) =>
      (await foldersIn(path.join(root.dir, owner))).map((repo) => ({
        repo: `${owner}/${repo}`,
        dir: path.join(root.dir, owner, repo)
      }))
    )
  );
  return repos.flat();
}
