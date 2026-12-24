/**
 * Path-boundary plane — one place that decides whether a write may touch a path.
 *
 * A block here reaches the trace and a `GuardIncident` under the
 * `path_boundary` guard id, so a false positive can be
 * diagnosed from the outside; tool sites do not throw their own "escapes the
 * workspace" errors.
 *
 * Threat model it is built for:
 *  - accidents (`rm -rf` in the wrong place, secrets written into tracked files)
 *  - prompt injection — content read from files or the web that tries to make
 *    the agent act outside the project
 *
 * Consequences for the shape of the decision:
 *  - Leaving the workspace is NOT a hard deny. It is an ASK, because a human who
 *    meant it should be able to say yes (and, in the GUI, "always allow this
 *    path"). A deny with no way out is the failure class this whole audit is
 *    about.
 *  - Harness-owned directories ARE a deny, because no legitimate user intent
 *    requires the agent to edit Mokun's own index. The block explains itself and
 *    names the real fix instead of just refusing.
 *  - Absolute paths under the known workspace root are INSIDE, not outside —
 *    resolve via `resolveWorkspaceToolPath` when a root is available. Treating
 *    every `/…` string as an escape produced false permission prompts while the
 *    write site nested the same path under the project.
 */

import { normalizeWorkspaceRelPath } from "../../tools/workspace/workspace-scan-utils.js";
import nodePath from "node:path";
import { phrase, renderBasePhrase } from "../presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { PolicyRefusal } from "../steering-render.js";
import { workspaceHookScriptPaths } from "../../hooks/hook-script-refs.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import {
  extractWritePathsFromArgs,
  extractWriteSubjectPaths,
  resolveToolCallEffects
} from "../../tools/tool-effects.js";
import { resolveWorkspaceToolPath } from "../../tools/workspace/workspace-path-resolve.js";
import {
  canonicalizeFsPath,
  foldWin32Aliases,
  isWin32Host,
  PROJECT_CONSENT_ENTRIES,
  realpathFollowingLinks,
  relativeInside
} from "../../tools/workspace-write/path-identity.js";
import { isCodeMockupSegments } from "../../design/code-mockups.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  buildHarnessOwnedPathRefusal,
  buildHarnessScratchGuidance
} from "./harness-owned-path-messages.js";
import { denyVerdict, isUnderAllowedPrefix } from "./path-boundary-read.js";
import {
  buildOutsideWorkspaceMessage,
  buildOutsideWorkspaceRefusal,
  outsideWorkspacePhrase,
  gitControlEntry,
  harnessOwnedBelowRoots,
  HARNESS_OWNED_DIRECTORY_NAMES,
  projectControlEntry
} from "./path-boundary-roots.js";
import { trimTrailing } from "../../utils/char-trim.js";

export { boundaryRefusal, evaluateReadBoundary, externalReadPaths } from "./path-boundary-read.js";
export {
  buildOutsideWorkspaceMessage,
  buildOutsideWorkspaceRefusal
} from "./path-boundary-roots.js";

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

export type PathBoundaryDecision = "allow" | "ask" | "deny";

export interface PathBoundaryVerdict {
  decision: PathBoundaryDecision;
  /** Model-facing explanation (dialog prose for `ask`). Empty for `allow`. */
  message: string;
  /** An `allow` that carries a caveat the model should read (rendered as guidance, never a refusal). */
  guidance?: PolicyRefusal;
  /** For `ask`: the catalog phrase `message` renders — the dialog shows it per UI language. */
  messagePhrase?: DisplayPhrase;
  /** Stable subject for the policy engine / trace. */
  subject: string;
  /**
   * `ask` that no stored allow-rule, remembered folder, or auto-approval may
   * answer — only the user, for this call (consent-bearing config files).
   */
  alwaysAsk?: boolean;
  /**
   * What a caller that must refuse says: set on `deny` (where `message` is its
   * rendered text) and, for `ask`, the refusal a caller without a permission
   * channel returns.
   */
  refusal?: PolicyRefusal;
  /**
   * For `ask`: what a dialog that was not approved returns — the same steer as
   * `refusal`, but never claiming that no question could be asked.
   */
  declined?: PolicyRefusal;
  /** For a read `ask`: the folder "always allow" remembers (one outside path only). */
  rememberPrefix?: string;
  /** The path this verdict is about — the one a call naming several got it for; a read verdict names a single file. */
  path?: string;
}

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
 * (`design/code-mockups.ts` owns the segments). Written like project files, so
 * no lifetime caveat — and exactly as strict as the scratch zone about spelling.
 */
export function isCodeMockupPath(path: string): boolean {
  return isCodeMockupSegments(canonicalRelative(path).split("/"));
}

/** The two zones of `.mokun/` an agent may write; everything else there is harness-owned. */
function isSanctionedHarnessPath(path: string): boolean {
  return isHarnessScratchPath(path) || isCodeMockupPath(path);
}

function normalize(relOrAbsPath: string): string {
  const slashed = normalizeWorkspaceRelPath(relOrAbsPath);
  return isWin32Host() ? foldWin32Aliases(slashed).replace(/\\/g, "/") : slashed;
}

/** `normalize` plus dot-segment collapsing (`src/../.mokun/x` is `.mokun/x`). */
function canonicalRelative(relOrAbsPath: string): string {
  const collapsed = nodePath.posix.normalize(normalize(relOrAbsPath));
  return collapsed === "." ? "" : collapsed;
}

/** First path segment, or "" for an empty path. */
function firstSegment(path: string): string {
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

/**
 * The spelling of a write target that lands in harness-owned space — the
 * lexical one or its canonical on-disk identity (a symlink `x -> .mokun` makes
 * `x/y` the harness-owned `.mokun/y`). An unsanctioned hit outranks a sanctioned one:
 * `.mokun/tmp/link` pointing at the checkpoint store is not scratch.
 */
function harnessOwnedSpelling(
  lexical: string,
  rawPath: string,
  workspaceRoot?: string
): string | undefined {
  const hits = [lexical, ...consentSpellings(rawPath, workspaceRoot).spellings].filter(
    isHarnessOwnedPath
  );
  return hits.find((hit) => !isSanctionedHarnessPath(hit)) ?? hits[0];
}

/**
 * Does this path leave the workspace?
 *
 * With `workspaceRoot`, absolute-under-root paths are inside. Without a root,
 * the check stays syntactic (absolute / `~` / `..` escapes) so callers that
 * have not wired a root yet keep the conservative ASK.
 */
export function leavesWorkspace(path: string, workspaceRoot?: string): boolean {
  if (workspaceRoot?.trim()) {
    const resolved = resolveWorkspaceToolPath(path, workspaceRoot);
    if (resolved.kind === "outside") return true;
    return leavesWorkspaceRelative(resolved.relative);
  }
  return leavesWorkspaceRelative(path);
}

function leavesWorkspaceRelative(path: string): boolean {
  const normalized = normalize(path);
  if (normalized.startsWith("/") || /^[a-zA-Z]:\//.test(normalized)) return true;
  if (normalized.startsWith("~")) return true;
  let depth = 0;
  for (const segment of normalized.split("/")) {
    if (segment === "..") {
      depth -= 1;
      if (depth < 0) return true;
    } else if (segment !== "." && segment !== "") {
      depth += 1;
    }
  }
  return false;
}

function followedRelative(
  root: ReturnType<typeof canonicalizeFsPath>,
  target: string
): string | undefined {
  try {
    const real = canonicalizeFsPath(realpathFollowingLinks(target));
    return relativeInside(root, real)?.split(nodePath.sep).join("/");
  } catch (error) {
    noteSuppressedError("path-boundary-policy.followedRelative", error, "probe");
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
function consentSpellings(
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
function hookScriptsOf(workspaceRoot?: string): string[] {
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

function consentConfigVerdict(configPath: string, toolName: string): PathBoundaryVerdict {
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

/**
 * Handler-resolved writers (`download_file`, deliverables) declare no path
 * arguments — the handler picks the destination from aliases (`path`, `dest`,
 * `output`, …). Every short single-line string argument is a candidate, so no
 * alias spelling reaches a consent-bearing config unasked.
 */
function handlerDestinationCandidates(args: Record<string, unknown>): string[] {
  return Object.values(args).filter(
    (value): value is string =>
      typeof value === "string" && value.length > 0 && value.length <= 1024 && !value.includes("\n")
  );
}

/**
 * The `alwaysAsk` verdict when ANY write path of this call (multi-file edits,
 * patches, move targets — per `tool-effects.ts`) is a consent-bearing config.
 */
export function findConsentBearingWrite(input: {
  toolName: string;
  args: Record<string, unknown> | string;
  workspaceRoot?: string;
  /** Folders other than the workspace the call may write (grants, remembered rules). */
  allowedPathPrefixes?: string[];
  /** A stored allow-rule covers the folders: a harness-owned directory in one is still refused. */
  folderGranted?: boolean;
}): PathBoundaryVerdict | undefined {
  const args =
    typeof input.args === "string"
      ? parseNormalizedToolArguments(input.args, { toolName: input.toolName })
      : input.args;
  const effects = resolveToolCallEffects(input.toolName, args);
  if (!effects?.writesFiles) return undefined;
  const candidates = extractWritePathsFromArgs(input.toolName, args);
  if (effects.pathObservation === "result") candidates.push(...handlerDestinationCandidates(args));
  if (candidates.length === 0) return undefined;
  const hookScripts = hookScriptsOf(input.workspaceRoot);
  for (const writePath of candidates) {
    const configPath = consentBearingTarget(writePath, input.workspaceRoot, hookScripts);
    if (configPath) return consentConfigVerdict(configPath, input.toolName);
    const resolved = input.workspaceRoot?.trim()
      ? resolveWorkspaceToolPath(writePath, input.workspaceRoot)
      : undefined;
    if (resolved?.kind !== "outside") continue;
    const owed = outsideProjectVerdict(
      resolved.absolute,
      input.toolName,
      input.workspaceRoot,
      input.allowedPathPrefixes ?? [],
      input.folderGranted === true
    );
    if (owed) return owed;
  }
  return undefined;
}

function grantedDirectories(prefixes: readonly string[]): string[] {
  return prefixes.map((prefix) => prefix.trim()).filter((prefix) => prefix.length > 0);
}

/**
 * What a write to an absolute path outside the workspace owes because of the
 * project it sits in: a consent-bearing config or git control file under any
 * root that holds it (`alwaysAsk`), and — when a grant or stored rule covers
 * the folder — a harness-owned directory (deny). Everything else is the
 * folder question.
 */
function outsideProjectVerdict(
  absolute: string,
  toolName: string,
  workspaceRoot: string | undefined,
  prefixes: readonly string[],
  folderGranted: boolean
): PathBoundaryVerdict | undefined {
  const roots = grantedDirectories(prefixes).filter((root) =>
    isUnderAllowedPrefix(absolute, [root])
  );
  for (const root of roots) {
    const config = consentBearingTarget(absolute, root, hookScriptsOf(root));
    if (config) return consentConfigVerdict(config, toolName);
  }
  const control = projectControlEntry(absolute);
  if (control) return consentConfigVerdict(control, toolName);
  if (!folderGranted) return undefined;
  const owned = harnessOwnedBelowRoots(absolute, [
    ...(workspaceRoot ? [workspaceRoot] : []),
    ...roots
  ]);
  return owned
    ? denyVerdict(buildHarnessOwnedPathRefusal(owned, firstSegment(owned), toolName), owned)
    : undefined;
}

/**
 * Decide what a write to `path` should do.
 *
 * `ask` is returned for paths outside the workspace and for consent-bearing
 * configs (`alwaysAsk`); the caller turns that into a permission prompt.
 * Callers without a permission channel must treat `ask` as `deny` (returning
 * `refusalMessage`) — never as `allow`.
 *
 * Pass `workspaceRoot` whenever it is known so absolute-under-root writes are
 * allowed instead of spuriously prompting.
 */
export function evaluatePathBoundary(input: {
  path: string;
  toolName: string;
  workspaceRoot?: string;
  /** Extra folders the user already granted (session working folder). */
  allowedPathPrefixes?: string[];
}): PathBoundaryVerdict {
  const consentConfig = consentBearingTarget(
    input.path,
    input.workspaceRoot,
    hookScriptsOf(input.workspaceRoot)
  );
  if (consentConfig) return consentConfigVerdict(consentConfig, input.toolName);
  const prefixes = (input.allowedPathPrefixes ?? []).filter((p) => p.trim());
  let path = normalize(input.path);
  if (input.workspaceRoot?.trim()) {
    const resolved = resolveWorkspaceToolPath(input.path, input.workspaceRoot);
    if (resolved.kind === "outside") {
      const granted = isUnderAllowedPrefix(resolved.absolute, prefixes);
      const owed = outsideProjectVerdict(
        resolved.absolute,
        input.toolName,
        input.workspaceRoot,
        prefixes,
        granted
      );
      if (owed) return owed;
      if (granted) return { decision: "allow", message: "", subject: resolved.absolute };
      return {
        decision: "ask",
        message: buildOutsideWorkspaceMessage(resolved.absolute, input.toolName),
        messagePhrase: outsideWorkspacePhrase(resolved.absolute, input.toolName),
        refusal: buildOutsideWorkspaceRefusal(resolved.absolute, input.toolName),
        declined: buildOutsideWorkspaceRefusal(resolved.absolute, input.toolName, true),
        subject: resolved.absolute
      };
    }
    path = normalize(resolved.relative);
  }
  const owned = harnessOwnedSpelling(path, input.path, input.workspaceRoot);
  if (owned) {
    path = owned;
    // The sanctioned scratch subtree is writable — it stays harness-owned, so
    // the verdict carries the lifetime caveat as `guidance` (callers surface
    // it as a steer note; a deny/ask still uses its own message). Everything else in the directory stays denied.
    if (isHarnessScratchPath(path)) {
      return {
        decision: "allow",
        message: "",
        guidance: buildHarnessScratchGuidance(path, input.toolName),
        subject: ".mokun/tmp"
      };
    }
    if (isCodeMockupPath(path))
      return { decision: "allow", message: "", subject: ".mokun/mockups" };
    return denyVerdict(
      buildHarnessOwnedPathRefusal(path, firstSegment(path), input.toolName),
      firstSegment(path)
    );
  }
  if (leavesWorkspace(path)) {
    return {
      decision: "ask",
      message: buildOutsideWorkspaceMessage(path, input.toolName),
      messagePhrase: outsideWorkspacePhrase(path, input.toolName),
      refusal: buildOutsideWorkspaceRefusal(path, input.toolName),
      declined: buildOutsideWorkspaceRefusal(path, input.toolName, true),
      subject: path
    };
  }
  return { decision: "allow", message: "", subject: path };
}

const VERDICT_SEVERITY: Record<PathBoundaryDecision, number> = { allow: 0, ask: 1, deny: 2 };

/** deny > ask > allow carrying a note > plain allow; the first of equals wins. */
function verdictRank(verdict: PathBoundaryVerdict): number {
  const noteBonus = verdict.decision === "allow" && verdict.guidance ? 0.5 : 0;
  return VERDICT_SEVERITY[verdict.decision] + noteBonus;
}

/**
 * The paths the write boundary judges for a call: the declared write subjects
 * and destinations (`pathArguments` + `writeScopeArguments` of its effect row,
 * aliases collapsed). A writer's destination argument that no row declares gets
 * no verdict — `tool-effects-read-only.test.ts` fails the schema that has one.
 */
export function writeBoundaryPaths(toolName: string, args: Record<string, unknown>): string[] {
  return extractWriteSubjectPaths(toolName, args);
}

/**
 * The boundary verdict for a call that writes files: EVERY write path of the
 * call (multi-file edits, patches, move targets — per `tool-effects.ts`) is
 * judged and the strictest verdict wins, so the second file of a batch gets no
 * weaker check than the first. A consent-bearing config anywhere in the call is
 * included. `storedRuleCoversPaths` (a stored allow-rule matched) skips the
 * folder checks but never the consent check.
 */
export function evaluateWriteCallBoundary(input: {
  toolName: string;
  args: Record<string, unknown> | string;
  workspaceRoot?: string;
  allowedPathPrefixes?: string[];
  storedRuleCoversPaths?: boolean;
}): PathBoundaryVerdict | undefined {
  const args =
    typeof input.args === "string"
      ? parseNormalizedToolArguments(input.args, { toolName: input.toolName })
      : input.args;
  if (!resolveToolCallEffects(input.toolName, args)?.writesFiles) return undefined;
  const consent = findConsentBearingWrite({
    toolName: input.toolName,
    args,
    ...(input.workspaceRoot ? { workspaceRoot: input.workspaceRoot } : {}),
    ...(input.allowedPathPrefixes?.length
      ? { allowedPathPrefixes: input.allowedPathPrefixes }
      : {}),
    ...(input.storedRuleCoversPaths ? { folderGranted: true } : {})
  });
  if (input.storedRuleCoversPaths) return consent;
  const verdicts: PathBoundaryVerdict[] = writeBoundaryPaths(input.toolName, args).map((path) => ({
    ...evaluatePathBoundary({
      path,
      toolName: input.toolName,
      ...(input.workspaceRoot ? { workspaceRoot: input.workspaceRoot } : {}),
      ...(input.allowedPathPrefixes?.length
        ? { allowedPathPrefixes: input.allowedPathPrefixes }
        : {})
    }),
    path
  }));
  if (consent) verdicts.unshift(consent);
  return verdicts.reduce<PathBoundaryVerdict | undefined>(
    (best, verdict) => (best && verdictRank(best) >= verdictRank(verdict) ? best : verdict),
    undefined
  );
}
