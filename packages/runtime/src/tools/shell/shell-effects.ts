import path from "node:path";

import { isUnsanctionedHarnessPath } from "../../workspace/harness-owned-paths.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface ShellWorkspaceEffects {
  touched: string[];
  deleted: string[];
  /** Written or removed by git from commits older than the command: on disk, but nobody's work here. */
  broughtByGit?: string[];
}

/** Every path that is no longer as it was before the command. */
export function shellEffectPaths(effects: ShellWorkspaceEffects | null): string[] {
  return effects ? [...effects.touched, ...effects.deleted, ...(effects.broughtByGit ?? [])] : [];
}

const EFFECT_KINDS = ["touched", "deleted", "broughtByGit"] as const;

/** The same effects with each kind's paths mapped; an empty `broughtByGit` is left out. */
function mapEffects(
  effects: ShellWorkspaceEffects,
  map: (paths: string[]) => string[]
): ShellWorkspaceEffects {
  const brought = map(effects.broughtByGit ?? []);
  return {
    touched: map(effects.touched),
    deleted: map(effects.deleted),
    ...(brought.length > 0 ? { broughtByGit: brought } : {})
  };
}

/**
 * Compiler / OS noise that shells touch constantly (tsc → *.tsbuildinfo), and
 * Mokun's own files (`.mokun/` indexes and settings, `.codegraph/`) that the
 * runtime writes while the command runs. Still may exist on disk; must not
 * steer the model or mark "workspace changed". The model's sanctioned scratch
 * and mockup folders stay effects.
 */
export function isNoiseShellEffectPath(relativePath: string): boolean {
  if (isUnsanctionedHarnessPath(relativePath)) return true;
  const base = path.basename(relativePath).toLowerCase();
  if (base.endsWith(".tsbuildinfo")) return true;
  if (base === ".ds_store") return true;
  return false;
}

export function withoutNoiseShellEffects(effects: ShellWorkspaceEffects): ShellWorkspaceEffects {
  return mapEffects(effects, (paths) => paths.filter((p) => !isNoiseShellEffectPath(p)));
}

/**
 * The effects travel inside the result text the model reads and history keeps,
 * so they are sentences with JSON-quoted paths, written and read only here.
 */
const EFFECT_LABELS: Readonly<Record<keyof ShellWorkspaceEffects, string>> = {
  touched: "Files changed by this command: ",
  deleted: "Files deleted by this command: ",
  broughtByGit: "Files git brought from existing commits: "
};

/** Deduplicated, sorted effect paths (workspace-relative — the paths the model uses). */
export function toModelFacingShellEffects(effects: ShellWorkspaceEffects): ShellWorkspaceEffects {
  return mapEffects(effects, (paths) => [...new Set(paths)].sort());
}

export function appendShellEffects(output: string, effects: ShellWorkspaceEffects): string {
  const modelEffects = toModelFacingShellEffects(withoutNoiseShellEffects(effects));
  // One fact, once: the files the command changed (the checkpoint line adds that they are undoable).
  const lines = EFFECT_KINDS.flatMap((kind) => {
    const paths = modelEffects[kind] ?? [];
    if (paths.length === 0) return [];
    return [EFFECT_LABELS[kind] + paths.map((p) => JSON.stringify(p)).join(", ")];
  });
  return lines.length === 0 ? output : `${output}\n\n${lines.join("\n")}`;
}

/** The last such line wins: the harness appends after whatever the command printed. */
function lastEffectPaths(lines: readonly string[], label: string): string[] | null {
  const line = lines.findLast((candidate) => candidate.startsWith(label));
  if (line === undefined) return null;
  try {
    const parsed = JSON.parse(`[${line.slice(label.length)}]`) as unknown[];
    return parsed.filter((value): value is string => typeof value === "string");
  } catch (error) {
    noteSuppressedError("shell-effects.parseShellEffects", error, "probe");
    return null;
  }
}

export function parseShellEffects(output: string): ShellWorkspaceEffects | null {
  const lines = output.split(/\r?\n/);
  const touched = lastEffectPaths(lines, EFFECT_LABELS.touched);
  const deleted = lastEffectPaths(lines, EFFECT_LABELS.deleted);
  const broughtByGit = lastEffectPaths(lines, EFFECT_LABELS.broughtByGit);
  if (!touched && !deleted && !broughtByGit) return null;
  return {
    touched: touched ?? [],
    deleted: deleted ?? [],
    ...(broughtByGit ? { broughtByGit } : {})
  };
}
