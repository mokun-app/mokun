/**
 * Workspace grants — the ONE root plane every tool consumer resolves against.
 *
 * A grant is a folder beyond the workspace root. `access` splits the class:
 * `read` grants (reference material, project context paths) must never reach
 * `validateSandbox` as a write root — a write handler that passes them lets
 * the model edit or delete inside a folder the user marked read-only. `write`
 * grants (the chat working folder, the chat project's library of promoted
 * artifacts) are read + write.
 *
 * Origins are a fixed enum (Security-Hardening-Plan: extra-root origins are
 * not free strings); a persisted grant with any other origin is dropped
 * (fail closed). The UI stays single-folder: relative paths resolve into the
 * PRIMARY write grant (the working folder — never the project library),
 * absolute paths must hit a grant. Code mode has no grants — its only root is
 * `workspaceRoot`.
 *
 * Every handler resolves its roots here; none reads a folder field directly.
 */

import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { isEscapingRelative, stripWindowsVerbatimPrefix } from "@mokun/core";

import { skillGrantRoots, type SkillPathLookup } from "../../../skills/skill-path-resolve.js";
import { approvedExternalReadRoots } from "../../../permissions/external-read-approval.js";
import { mapPathToWorkingFolder } from "../../../chat/chat-deliverable-path-policy.js";
import type { ProjectKnowledgeSource } from "../../../project-knowledge/project-knowledge-types.js";
import { resolveWorkspaceToolAbsPath } from "../../workspace/workspace-path-resolve.js";
import { validateSandbox } from "../../workspace-write/guards.js";
import { canonicalizeFsPath, relativeInside } from "../../workspace-write/path-identity.js";
import type { ReadOnlyDocument } from "../../shell-sandbox/types.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { trimTrailing } from "../../../utils/char-trim.js";

export const WORKSPACE_GRANT_ORIGINS = [
  "working-folder",
  "project-library",
  "allowed-write-path",
  "project-context",
  "in-context-file",
  "skill"
] as const;
export type WorkspaceGrantOrigin = (typeof WORKSPACE_GRANT_ORIGINS)[number];
export type WorkspaceGrantAccess = "read" | "write";

export interface WorkspaceGrant {
  id: string;
  path: string;
  access: WorkspaceGrantAccess;
  origin: WorkspaceGrantOrigin;
  label: string;
}

/**
 * Where a consumer's roots come from. `grants` is canonical; the legacy pair
 * (`workingFolder` + `readOnlyRoots`) is accepted as input only and projected
 * into grants by {@link resolveWorkspaceGrants}.
 */
export interface SandboxRootSource {
  grants?: readonly WorkspaceGrant[] | undefined;
  readOnlyRoots?: readonly string[] | undefined;
  workingFolder?: string | null | undefined;
}

export function isWorkspaceGrantOrigin(value: unknown): value is WorkspaceGrantOrigin {
  return (
    typeof value === "string" && (WORKSPACE_GRANT_ORIGINS as readonly string[]).includes(value)
  );
}

/** Origins that may carry write access; every other origin is read-only. */
const WRITABLE_GRANT_ORIGINS: ReadonlySet<WorkspaceGrantOrigin> = new Set([
  "working-folder",
  "project-library",
  // The user's "always allow this folder" answer (path-allowlist): the
  // permission plane remembers the prefix, this origin makes it executable.
  "allowed-write-path"
]);

function grantId(origin: WorkspaceGrantOrigin, grantPath: string): string {
  return `${origin}:${grantPath}`;
}

function cleanPath(raw: string): string {
  const plain = stripWindowsVerbatimPrefix(raw.trim());
  return trimTrailing(path.resolve(plain), "\\/") || path.resolve(plain);
}

export function makeWorkspaceGrant(
  origin: WorkspaceGrantOrigin,
  rawPath: string,
  access: WorkspaceGrantAccess,
  label?: string
): WorkspaceGrant {
  const grantPath = cleanPath(rawPath);
  return {
    id: grantId(origin, grantPath),
    path: grantPath,
    // Only the origins in WRITABLE_GRANT_ORIGINS are ever writable.
    access: WRITABLE_GRANT_ORIGINS.has(origin) ? access : "read",
    origin,
    label: label?.trim() || path.basename(grantPath) || grantPath
  };
}

/** A project document: the file and the name the project lists it under. */
export interface InContextFile {
  path: string;
  name: string;
}

export interface BuildWorkspaceGrantsInput {
  workingFolder?: string | null | undefined;
  /** Chat project library (promoted artifacts) — writable from every chat of the project. */
  projectLibrary?: string | null | undefined;
  /** Folders the user remembered as "always allow writes" (config-wide path allowlist). */
  allowedWriteRoots?: readonly string[] | undefined;
  readOnlyRoots?: readonly string[] | undefined;
  /** Files the chat project keeps In context: read-only even inside a write grant (its library). */
  inContextFiles?: readonly InContextFile[] | undefined;
  skillRoots?: readonly string[] | undefined;
}

/** Build the grant list from the single-folder UI state (dedup by path, write wins). */
export function buildWorkspaceGrants(input: BuildWorkspaceGrantsInput): WorkspaceGrant[] {
  const grants: WorkspaceGrant[] = [];
  const seen = new Set<string>();
  const push = (grant: WorkspaceGrant) => {
    if (seen.has(grant.path)) return;
    seen.add(grant.path);
    grants.push(grant);
  };
  const folder = input.workingFolder?.trim();
  if (folder) push(makeWorkspaceGrant("working-folder", folder, "write"));
  const library = input.projectLibrary?.trim();
  if (library) push(makeWorkspaceGrant("project-library", library, "write", "Project library"));
  // Before read-only roots so a path that is both keeps write (write wins).
  for (const root of input.allowedWriteRoots ?? []) {
    if (!root?.trim()) continue;
    push(makeWorkspaceGrant("allowed-write-path", root, "write", "Always-allowed folder"));
  }
  for (const root of input.readOnlyRoots ?? []) {
    if (!root?.trim()) continue;
    push(makeWorkspaceGrant("project-context", root, "read"));
  }
  for (const file of input.inContextFiles ?? []) {
    if (!file.path.trim()) continue;
    push(makeWorkspaceGrant("in-context-file", file.path, "read", file.name));
  }
  for (const root of input.skillRoots ?? []) {
    if (!root?.trim()) continue;
    push(makeWorkspaceGrant("skill", root, "read"));
  }
  return grants;
}

/** Decode persisted grants (session JSON). Unknown origins / shapes are dropped. */
export function normalizeWorkspaceGrants(raw: unknown): WorkspaceGrant[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkspaceGrant[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (!isWorkspaceGrantOrigin(record.origin)) continue;
    if (typeof record.path !== "string" || !record.path.trim()) continue;
    const access: WorkspaceGrantAccess = record.access === "write" ? "write" : "read";
    const grant = makeWorkspaceGrant(
      record.origin,
      record.path,
      access,
      typeof record.label === "string" ? record.label : undefined
    );
    if (seen.has(grant.path)) continue;
    seen.add(grant.path);
    out.push(grant);
  }
  return out;
}

/** The canonical grant list for a source (explicit grants win over the legacy pair). */
export function resolveWorkspaceGrants(source: SandboxRootSource): WorkspaceGrant[] {
  if (source.grants) return [...source.grants];
  return buildWorkspaceGrants({
    workingFolder: source.workingFolder ?? null,
    readOnlyRoots: source.readOnlyRoots
  });
}

/** Relative paths resolve into this grant (the chat working folder — never the project library). */
export function primaryWriteGrant(source: SandboxRootSource): WorkspaceGrant | null {
  return (
    resolveWorkspaceGrants(source).find(
      (grant) => grant.origin === "working-folder" && grant.access === "write"
    ) ?? null
  );
}

/**
 * The working-folder grant whatever its access: the explorer lists and reads a
 * read-only folder, and refuses to write into it.
 */
export function workingFolderGrant(source: SandboxRootSource): WorkspaceGrant | null {
  return resolveWorkspaceGrants(source).find((grant) => grant.origin === "working-folder") ?? null;
}

/** Path of the primary write grant — the projection path-mapping helpers take. */
export function primaryWriteGrantPath(source: SandboxRootSource): string | null {
  return primaryWriteGrant(source)?.path ?? null;
}

/**
 * The project document a mutation of `target` would change — the file itself,
 * or a folder that holds it (deleting or moving the folder takes it along).
 * Compared by canonical identity, so a link or another spelling is no way
 * around it. `target` may not exist yet; a moved-from or written-over path is
 * asked about like any other.
 */
export function inContextFileUnder(
  target: string,
  source: SandboxRootSource
): WorkspaceGrant | null {
  const files = resolveWorkspaceGrants(source).filter(
    (grant) => grant.origin === "in-context-file"
  );
  if (files.length === 0) return null;
  const subjects = [path.resolve(target)];
  try {
    subjects.push(realpathSync(target));
  } catch (error) {
    noteSuppressedError("sandbox-roots.inContextFileUnder", error, "probe");
  }
  const identities = subjects.map((subject) => canonicalizeFsPath(subject));
  return (
    files.find((file) => {
      const protectedFile = canonicalizeFsPath(file.path);
      return identities.some((identity) => relativeInside(identity, protectedFile) !== null);
    }) ?? null
  );
}

/** The project documents kept In context, as the shell sandbox keeps them read-only. */
export function inContextDocuments(source: SandboxRootSource): ReadOnlyDocument[] {
  return resolveWorkspaceGrants(source)
    .filter((grant) => grant.origin === "in-context-file")
    .map((grant) => ({ path: grant.path, name: grant.label }));
}

/** Extra roots a write (create/edit/delete/move) may target. */
export function resolveWriteSandboxRoots(source: SandboxRootSource): string[] {
  return resolveWorkspaceGrants(source)
    .filter((grant) => grant.access === "write")
    .map((grant) => grant.path);
}

/** Read-only extra roots (never writable). */
export function resolveReadOnlySandboxRoots(source: SandboxRootSource): string[] {
  return resolveWorkspaceGrants(source)
    .filter((grant) => grant.access === "read")
    .map((grant) => grant.path);
}

/** Extra roots a read may target: the grants, and what the user approved for this call. */
export function resolveReadSandboxRoots(source: SandboxRootSource): string[] {
  return [
    ...resolveReadOnlySandboxRoots(source),
    ...resolveWriteSandboxRoots(source),
    ...approvedExternalReadRoots()
  ];
}

/**
 * Every folder a read opens without a question: the grants and the readable
 * skill packages. The path-boundary plane (main run, guards, sub-agents) and
 * the read handlers resolve against this same set.
 */
export function resolveGrantedReadRoots(
  grants: readonly WorkspaceGrant[],
  readableSkills: readonly SkillPathLookup[]
): string[] {
  const all = [...grants, ...buildWorkspaceGrants({ skillRoots: skillGrantRoots(readableSkills) })];
  return [
    ...resolveReadOnlySandboxRoots({ grants: all }),
    ...resolveWriteSandboxRoots({ grants: all })
  ];
}

export interface GrantPathContext extends SandboxRootSource {
  workspaceRoot: string;
}

function mapIntoGrants(requested: string, ctx: GrantPathContext): string {
  const folder = primaryWriteGrantPath(ctx);
  const mapped = mapPathToWorkingFolder(requested, folder, ctx.workspaceRoot);
  if (mapped) return mapped;
  return resolveWorkspaceToolAbsPath(requested, ctx.workspaceRoot);
}

/**
 * Resolve a model path for READING by a non-workspace tool (analysis inputs,
 * image embeds, templates). Relative → primary write grant (then workspace /
 * chat scope); absolute must sit in the workspace or a grant. Throws on escape.
 */
export function resolveGrantedReadPath(requested: string, ctx: GrantPathContext): string {
  const abs = mapIntoGrants(requested, ctx);
  return validateSandbox(ctx.workspaceRoot, abs, resolveReadSandboxRoots(ctx));
}

/**
 * Resolve a model path for WRITING by a non-workspace tool. Only write grants
 * (never read-only ones) extend the workspace root. Throws on escape.
 */
export function resolveGrantedWritePath(requested: string, ctx: GrantPathContext): string {
  const abs = mapIntoGrants(requested, ctx);
  return validateSandbox(ctx.workspaceRoot, abs, resolveWriteSandboxRoots(ctx), {
    access: "write"
  });
}

/** Like {@link resolveGrantedReadPath} but null instead of throwing / when missing. */
export function tryResolveGrantedReadPath(
  requested: string,
  ctx: GrantPathContext,
  options: { mustExist?: boolean } = {}
): string | null {
  try {
    const abs = resolveGrantedReadPath(requested, ctx);
    if (options.mustExist && !existsSync(abs)) return null;
    return abs;
  } catch (error) {
    noteSuppressedError("sandbox-roots.tryResolveGrantedReadPath", error, "probe");
    return null;
  }
}

/**
 * Model-facing path for an absolute target: workspace-relative inside the
 * root (`artifacts/…`), absolute for anything in a grant — the same spelling
 * `workspace_*` tools report for working-folder files, so a later read/edit
 * and the write plane's `writtenPaths` resolve it unchanged.
 */
export function displayGrantedPath(absPath: string, ctx: GrantPathContext): string {
  const abs = path.resolve(absPath);
  const wsRel = path.relative(ctx.workspaceRoot, abs);
  if (wsRel !== "" && !isEscapingRelative(wsRel)) {
    return wsRel.split(path.sep).join("/");
  }
  return abs.split(path.sep).join("/");
}

/**
 * Checkpoint subject for a physical write: workspace-relative inside the
 * root, absolute inside a grant (the checkpoint plane accepts both).
 */
export function checkpointSubjectPath(absPath: string, workspaceRoot: string): string {
  const rel = path.relative(workspaceRoot, absPath);
  if (rel && !isEscapingRelative(rel)) return rel.split(path.sep).join("/");
  return absPath;
}

/**
 * Knowledge-index sources for the grants (every grant is readable). Merged
 * with configured sources by path — a project-context path that is already a
 * configured source keeps its configured entry.
 */
export function mergeGrantKnowledgeSources(
  configured: readonly ProjectKnowledgeSource[],
  source: SandboxRootSource
): ProjectKnowledgeSource[] {
  const seen = new Set(configured.map((entry) => path.resolve(entry.path)));
  const merged = [...configured];
  for (const grant of resolveWorkspaceGrants(source)) {
    // A project document is already a configured `document` source.
    if (grant.origin === "in-context-file" || seen.has(grant.path)) continue;
    seen.add(grant.path);
    merged.push({ path: grant.path, label: grant.label, kind: "read-only" });
  }
  return merged;
}
