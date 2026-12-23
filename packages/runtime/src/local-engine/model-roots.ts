/**
 * Folders that hold downloaded models: Mokun's own, those the user added, and
 * those of other apps on this computer. Only its own does Mokun ever change.
 */

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import type { LocalEngineSettings } from "./local-engine-settings.js";
import { readText } from "./model-layout.js";

/** `folder`: one the user added. */
export type ModelRootKind = "own" | "folder" | "lmstudio" | "huggingface";

export interface ModelRoot {
  kind: ModelRootKind;
  dir: string;
}

export function ownModelsDir(settings: LocalEngineSettings = {}, home = os.homedir()): string {
  return settings.modelsDir?.trim() || path.join(home, ".mokun", "local-models");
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
 * Mokun's own folders first: a model that is in several counts as Mokun's.
 * The standard folder is always among them.
 */
export function modelRoots(settings: LocalEngineSettings = {}, home = os.homedir()): ModelRoot[] {
  const own = new Set([ownModelsDir(settings, home), ownModelsDir({}, home)]);
  const added = (settings.moreModelDirs ?? []).filter((dir) => !own.has(dir));
  return [
    ...[...own].map((dir): ModelRoot => ({ kind: "own", dir })),
    ...added.map((dir): ModelRoot => ({ kind: "folder", dir })),
    ...(settings.useOtherAppsModels ? otherAppsRoots(home) : [])
  ];
}
