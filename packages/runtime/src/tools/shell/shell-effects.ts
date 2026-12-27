import path from "node:path";

import { isUnsanctionedHarnessPath } from "../../workspace/harness-owned-paths.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface ShellWorkspaceEffects {
  touched: string[];
  deleted: string[];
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
  return {
    touched: effects.touched.filter((p) => !isNoiseShellEffectPath(p)),
    deleted: effects.deleted.filter((p) => !isNoiseShellEffectPath(p))
  };
}

/**
 * The effects travel inside the result text the model reads and history keeps,
 * so they are sentences with JSON-quoted paths, written and read only here.
 */
const EFFECT_LABELS: Readonly<Record<keyof ShellWorkspaceEffects, string>> = {
  touched: "Files changed by this command: ",
  deleted: "Files deleted by this command: "
};

/** Deduplicated, sorted effect paths (workspace-relative — the paths the model uses). */
export function toModelFacingShellEffects(effects: ShellWorkspaceEffects): ShellWorkspaceEffects {
  const mapPaths = (paths: string[]): string[] => [...new Set(paths)].sort();
  return {
    touched: mapPaths(effects.touched),
    deleted: mapPaths(effects.deleted)
  };
}

export function appendShellEffects(output: string, effects: ShellWorkspaceEffects): string {
  const modelEffects = toModelFacingShellEffects(withoutNoiseShellEffects(effects));
  // One fact, once: the files the command changed (the checkpoint line adds that they are undoable).
  const lines = (["touched", "deleted"] as const)
    .filter((kind) => modelEffects[kind].length > 0)
    .map(
      (kind) => EFFECT_LABELS[kind] + modelEffects[kind].map((p) => JSON.stringify(p)).join(", ")
    );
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
  if (!touched && !deleted) return null;
  return { touched: touched ?? [], deleted: deleted ?? [] };
}
