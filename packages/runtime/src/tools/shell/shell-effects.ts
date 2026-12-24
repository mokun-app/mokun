import path from "node:path";

import { isUnsanctionedHarnessPath } from "../../agent/policy/path-boundary-policy.js";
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

export const SHELL_EFFECTS_MARKER = "[MOKUN_SHELL_EFFECTS]";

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
  if (modelEffects.touched.length === 0 && modelEffects.deleted.length === 0) return output;
  // One fact, once: the files the command changed (the checkpoint line adds that they are undoable).
  return `${output}\n\n${SHELL_EFFECTS_MARKER}${JSON.stringify(modelEffects)}`;
}

export function parseShellEffects(output: string): ShellWorkspaceEffects | null {
  const start = output.indexOf(SHELL_EFFECTS_MARKER);
  if (start < 0) return null;
  const line = output
    .slice(start + SHELL_EFFECTS_MARKER.length)
    .split(/\r?\n/, 1)[0]
    ?.trim();
  if (!line) return null;
  try {
    const parsed = JSON.parse(line) as Partial<ShellWorkspaceEffects>;
    return {
      touched: Array.isArray(parsed.touched)
        ? parsed.touched.filter((value): value is string => typeof value === "string")
        : [],
      deleted: Array.isArray(parsed.deleted)
        ? parsed.deleted.filter((value): value is string => typeof value === "string")
        : []
    };
  } catch (error) {
    noteSuppressedError("shell-effects.parseShellEffects", error, "probe");
    return null;
  }
}
