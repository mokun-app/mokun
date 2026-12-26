import path from "node:path";

import { renderBlockedRefusal } from "../../../../agent/policy/steering-render.js";
import { noteSuppressedError } from "../../../../utils/unknown-error.js";
import { validateSandbox } from "../../../../workspace/guards.js";
import { expandShellPath } from "../../../../sandbox/shell/shell-command-segments.js";

/**
 * Model-supplied `working_directory` for shell_exec/shell_start. With write
 * grants the default cwd is the primary grant (the chat working folder) and
 * relative paths resolve against it; a directory must stay inside the
 * workspace or a write grant — anything else is refused (same class as other
 * workspace-escape airlocks — do not pass it through to spawn). `base`
 * overrides the default cwd (null = the workspace root) when the write grants
 * include roots that are not a working folder (the chat project library).
 */
export function resolveContainedWorkingDirectory(
  workspaceRoot: string,
  requested: string | undefined,
  writeRoots: readonly string[] = [],
  options: { base?: string | null } = {}
): { ok: true; cwd: string } | { ok: false; error: string } {
  const root = path.normalize(workspaceRoot);
  const preferred = options.base !== undefined ? options.base : writeRoots[0];
  const base = preferred ? path.normalize(preferred) : root;
  if (!requested || !requested.trim()) return { ok: true, cwd: base };
  const expanded = expandShellPath(requested.trim());
  const cwd = path.isAbsolute(expanded)
    ? path.normalize(expanded)
    : path.normalize(path.join(base, expanded));
  // Canonical identity (symlinks, case aliases, a trailing separator on a root) rather than a prefix test.
  let contained = true;
  try {
    validateSandbox(root, cwd, [...writeRoots]);
  } catch (error) {
    noteSuppressedError("shell-working-directory.resolveContainedWorkingDirectory", error, "probe");
    contained = false;
  }
  if (!contained) {
    return {
      ok: false,
      // A rendered refusal, so the tool card shows it as a policy refusal.
      error: renderBlockedRefusal({
        code: "working_directory",
        body:
          writeRoots.length > 0
            ? `working_directory must stay inside the workspace or the working folder (${base})`
            : `working_directory must stay inside the workspace (${root})`
      })
    };
  }
  return { ok: true, cwd };
}
