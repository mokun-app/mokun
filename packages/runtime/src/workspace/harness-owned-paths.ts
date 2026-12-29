import { normalizeWorkspaceRelPath } from "./workspace-scan-utils.js";
import nodePath from "node:path";
import { foldWin32Aliases, isWin32Host } from "../utils/path-identity.js";
import { isCodeMockupSegments } from "../utils/code-mockups.js";
import { PROJECT_COMMAND_REL_DIRS } from "../contracts/command-file-dirs.js";
import { HARNESS_OWNED_DIRECTORY_NAMES } from "./harness-owned-directory-names.js";

/**
 * Directories Mokun owns inside a user project. The agent may READ them; it
 * must not author or delete inside them.
 *
 * `.codegraph/` is the reference case: it holds a generated code index. When a
 * project's tooling picks those files up (e.g. a Tailwind content glob), the
 * correct fix is to exclude the path in that tool's config — never to edit or delete Mokun's index, which is
 * regenerated anyway and will silently come back.
 */
export const HARNESS_OWNED_DIRECTORIES = HARNESS_OWNED_DIRECTORY_NAMES;

/**
 * Scratch subtree inside the harness-owned directory that MAY be written.
 *
 * `.mokun/tmp/` is the sanctioned scratch space for verification artifacts the
 * model needs on disk temporarily (build a generated-archive preview before
 * browser verify, stage a fixture); blocking it would push temp files into the
 * workspace root. Still harness-owned: everything
 * under `.mokun/tmp/` may vanish on the next run, and the block message says
 * so — the agent treats it as disposable, never as project source.
 */
export const HARNESS_SCRATCH_PREFIX = ".mokun/tmp";

/** True when the path is exactly the scratch area (or a file inside it). */
export function isHarnessScratchPath(path: string): boolean {
  const folded = canonicalRelative(path).toLowerCase();
  return folded === HARNESS_SCRATCH_PREFIX || folded.startsWith(`${HARNESS_SCRATCH_PREFIX}/`);
}

/**
 * `.mokun/mockups/<name>/…`: the code surface's durable design deliverables
 * (`utils/code-mockups.ts` owns the segments). Written like project files, so
 * no lifetime caveat — and exactly as strict as the scratch zone about spelling.
 */
export function isCodeMockupPath(path: string): boolean {
  return isCodeMockupSegments(canonicalRelative(path).split("/"));
}

/**
 * `.mokun/commands/<name>.md`: the project's own slash commands. Their author is
 * the user, and nothing in Mokun rewrites them, so a file tool writes one like
 * any project file; the sink guard watches what text reaches it.
 */
export function isProjectCommandPath(path: string): boolean {
  const folded = canonicalRelative(path).toLowerCase();
  const name = folded.slice(PROJECT_COMMAND_REL_DIRS.mokun.length + 1);
  return (
    folded.startsWith(`${PROJECT_COMMAND_REL_DIRS.mokun}/`) &&
    !name.includes("/") &&
    /^[^.].*\.md$/.test(name)
  );
}

/** The zones of `.mokun/` an agent may write; everything else there is harness-owned. */
export function isSanctionedHarnessPath(path: string): boolean {
  return isHarnessScratchPath(path) || isCodeMockupPath(path) || isProjectCommandPath(path);
}

export function normalize(relOrAbsPath: string): string {
  const slashed = normalizeWorkspaceRelPath(relOrAbsPath);
  return isWin32Host() ? foldWin32Aliases(slashed).replace(/\\/g, "/") : slashed;
}

/** `normalize` plus dot-segment collapsing (`src/../.mokun/x` is `.mokun/x`). */
function canonicalRelative(relOrAbsPath: string): string {
  const collapsed = nodePath.posix.normalize(normalize(relOrAbsPath));
  return collapsed === "." ? "" : collapsed;
}

/** First path segment, or "" for an empty path. */
export function firstSegment(path: string): string {
  return (
    canonicalRelative(path)
      .split("/")
      .find((segment) => segment.length > 0) ?? ""
  );
}

/** Case-folded like the consent check: `.MOKUN` is the same directory on a case-folding volume. */
export function isHarnessOwnedPath(path: string): boolean {
  const head = firstSegment(path).toLowerCase();
  return (HARNESS_OWNED_DIRECTORIES as readonly string[]).includes(head);
}

/** A workspace-relative path in harness-owned space outside the sanctioned scratch and mockup zones. */
export function isUnsanctionedHarnessPath(path: string): boolean {
  return isHarnessOwnedPath(path) && !isSanctionedHarnessPath(path);
}
