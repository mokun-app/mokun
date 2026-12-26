/**
 * The consent-bearing config of a workspace: which write targets Mokun later
 * executes, so only the user may approve them, for that one call.
 */

import nodePath from "node:path";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { PolicyRefusal } from "./steering-render.js";
import { workspaceHookScriptPaths } from "../../hooks/hook-script-refs.js";
import { resolveWorkspaceToolPath } from "../../workspace/workspace-path-resolve.js";
import {
  canonicalizeFsPath,
  PROJECT_CONSENT_ENTRIES,
  realpathFollowingLinks,
  relativeInside
} from "../../utils/path-identity.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { gitControlEntry } from "./path-boundary-roots.js";
import { trimTrailing } from "../../utils/char-trim.js";
import { normalize } from "../../workspace/harness-owned-paths.js";
import type { PathBoundaryVerdict } from "./path-boundary-policy.js";

function consentEntries(kind: "file" | "dir"): string[] {
  return PROJECT_CONSENT_ENTRIES.filter(
    (entry) => entry.toolWrite === "consent" && entry.kind === kind
  ).map((entry) => entry.segments.join("/"));
}

/**
 * Workspace files whose content Mokun executes only after the user's explicit
 * consent (`hooks/project-hooks-trust.ts`). A write to one — or to a directory
 * holding one — is an `alwaysAsk`: the model may author it when the user says
 * yes for that call, and what it writes still stays inert until the user
 * approves it in Mokun's settings. Checked before the harness-owned deny, so
 * this is the one sanctioned way into `.mokun/` besides scratch.
 *
 * The class is "what a consented hook runs", so it also covers the Claude
 * settings files hooks are imported from (`.claude/settings*.json`), the
 * conventional hook-script directories, and — read from the workspace's hook
 * files on each check — every script a hook command references
 * (`hooks/hook-script-refs.ts`).
 */
export const CONSENT_BEARING_CONFIG_PATHS: readonly string[] = consentEntries("file");

/** Directories every file of which is consent-bearing (hook scripts). */
export const CONSENT_BEARING_CONFIG_DIRECTORIES: readonly string[] = consentEntries("dir");

/** `.claude/settings*.json` — any settings variant a Claude import may read. */
const CLAUDE_SETTINGS_FILE_RE = /^\.claude\/settings[^/]*\.json$/;

function followedRelative(
  root: ReturnType<typeof canonicalizeFsPath>,
  target: string
): string | undefined {
  try {
    const real = canonicalizeFsPath(realpathFollowingLinks(target));
    return relativeInside(root, real)?.split(nodePath.sep).join("/");
  } catch (error) {
    noteSuppressedError("path-boundary-consent.followedRelative", error, "probe");
    return undefined;
  }
}

/**
 * Workspace-relative spellings of `rawPath`, lowercased (consent folds case
 * on every volume — fail closed): the lexical form, the resolved form and,
 * when the root is known, the canonical on-disk identity (`.MOKUN/HOOKS.JSON`
 * on a case-folding volume, an absolute alias of the workspace, a symlinked
 * directory are the same file). The root itself never qualifies.
 */
export function consentSpellings(
  rawPath: string,
  workspaceRoot?: string
): { spellings: string[]; target?: ReturnType<typeof canonicalizeFsPath> } {
  const spellings = new Set<string>();
  let identity: ReturnType<typeof canonicalizeFsPath> | undefined;
  const add = (value: string) => {
    const spelled = trimTrailing(nodePath.posix.normalize(normalize(value)), "/").toLowerCase();
    if (spelled && spelled !== "." && !spelled.startsWith("../")) spellings.add(spelled);
  };
  add(rawPath);
  if (workspaceRoot?.trim()) {
    const resolved = resolveWorkspaceToolPath(rawPath, workspaceRoot);
    if (resolved.kind === "inside") add(resolved.relative);
    const root = canonicalizeFsPath(workspaceRoot);
    const target = canonicalizeFsPath(
      resolved.kind === "inside"
        ? nodePath.join(workspaceRoot, resolved.relative)
        : resolved.absolute
    );
    const inside = relativeInside(root, target);
    if (inside) add(inside.split(nodePath.sep).join("/"));
    // A link in the last component lands on its real file: same verdict as a direct write.
    const followed = followedRelative(root, target.path);
    if (followed) add(followed);
    // The root itself (and anything above it) is refused by the write plane.
    if (relativeInside(target, root) === null) identity = target;
  }
  return { spellings: [...spellings], ...(identity ? { target: identity } : {}) };
}

/**
 * The consent-bearing config `rawPath` would write — the file itself, a file
 * under a consent-bearing directory, or a directory holding one.
 */
export function consentBearingTarget(
  rawPath: string,
  workspaceRoot?: string,
  hookScripts: readonly string[] = []
): string | undefined {
  const files = [...CONSENT_BEARING_CONFIG_PATHS, ...hookScripts];
  const { spellings, target } = consentSpellings(rawPath, workspaceRoot);
  for (const spelled of spellings) {
    for (const file of files) {
      const lower = file.toLowerCase();
      if (spelled === lower || lower.startsWith(`${spelled}/`)) return file;
    }
    for (const dir of CONSENT_BEARING_CONFIG_DIRECTORIES) {
      if (spelled === dir || dir.startsWith(`${spelled}/`)) return dir;
      if (spelled.startsWith(`${dir}/`)) return spelled;
    }
    if (CLAUDE_SETTINGS_FILE_RE.test(spelled)) return spelled;
    const git = gitControlEntry(spelled);
    if (git) return git;
  }
  // Same file by identity even when spelled outside the root (a symlinked
  // `.mokun/` written through its real location).
  if (target && workspaceRoot) {
    for (const file of files) {
      const identity = canonicalizeFsPath(nodePath.join(workspaceRoot, file));
      if (relativeInside(target, identity) !== null) return file;
    }
    for (const dir of CONSENT_BEARING_CONFIG_DIRECTORIES) {
      const identity = canonicalizeFsPath(nodePath.join(workspaceRoot, dir));
      if (relativeInside(target, identity) !== null || relativeInside(identity, target) !== null) {
        return dir;
      }
    }
  }
  return undefined;
}

/** Scripts the workspace's hook files run — read per check, never cached stale. */
export function hookScriptsOf(workspaceRoot?: string): string[] {
  return workspaceRoot?.trim() ? workspaceHookScriptPaths(workspaceRoot) : [];
}

function consentConfigWritePhrase(configPath: string, toolName: string): DisplayPhrase {
  return phrase("ask.permission.consent_config_write", { tool: toolName, path: configPath });
}

export function buildConsentConfigWriteMessage(configPath: string, toolName: string): string {
  return renderBasePhrase(consentConfigWritePhrase(configPath, toolName));
}

export function buildConsentConfigRefusal(
  configPath: string,
  toolName: string,
  asked = false
): PolicyRefusal {
  return {
    code: "user_consent_required",
    body:
      `\`${toolName}\` may not write \`${configPath}\` without the ` +
      (asked
        ? "user's confirmation, and the request was not approved. "
        : "user's confirmation, and this session has no way to ask. ") +
      "It configures commands that run " +
      "with the user's full environment, so only the user can enable it: describe the change you " +
      "want and let the user make it in Mokun's Project Hooks settings."
  };
}

export function consentConfigVerdict(configPath: string, toolName: string): PathBoundaryVerdict {
  return {
    decision: "ask",
    alwaysAsk: true,
    message: buildConsentConfigWriteMessage(configPath, toolName),
    messagePhrase: consentConfigWritePhrase(configPath, toolName),
    refusal: buildConsentConfigRefusal(configPath, toolName),
    declined: buildConsentConfigRefusal(configPath, toolName, true),
    subject: configPath
  };
}
