/**
 * Physical write target — ONE resolver from a model-facing path to the file
 * a write tool will actually touch, shared by the handlers (which write it)
 * and the executor write plane (which checkpoints it).
 *
 * Class of bug this closes: the handler wrote `workingFolder/<rel>` while the
 * plane checkpointed `workspaceRoot/<rel>` — rewind restored nothing, the
 * "checkpointed" note was false, and a later rewind could delete an
 * unrelated file at the checkpointed path. The checkpoint subject must be
 * derived from exactly what the handler will write, so both call this.
 *
 * Profiles (declared per tool in `TOOL_EFFECTS.targetProfile`):
 *  - `author`  create/append/replace: working-folder mapping, chat
 *               `artifacts/` redirect of NEW off-scope paths, artifact name
 *               normalization (content-aware for create/append; in chat an
 *               entry is named after its folder, an existing file keeps its name);
 *  - `edit`    anchored/symbol edits of existing files: working-folder
 *               mapping + artifact normalization, no redirect;
 *  - `entry`   delete/move: working-folder mapping + chat scope only — a
 *               directory is never renamed to `<dir>/index.md`.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

import {
  mapPathToWorkingFolder,
  resolveChatDeliverableWritePath,
  type PathRedirect
} from "../../workspace/chat-deliverable-path-policy.js";
import { keptLocation } from "../../workspace/chat-kept.js";
import type { ChatDeliverableScope } from "../../workspace/chat-session-layout.js";
import { officeSidecarPath } from "../office-sidecar.js";
import { toWorkspaceRelativePath } from "../../workspace/workspace-path-resolve.js";
import { validateWriteTarget } from "../../workspace/guards.js";
import {
  isArtifactsWorkspacePath,
  normalizeArtifactRequestedPath
} from "../artifact/artifact-path-utils.js";
import { artifactNamingOnDisk, resolveArtifactPath } from "../artifact/artifact-resolve.js";
import {
  displayGrantedPath,
  primaryWriteGrantPath,
  resolveWriteSandboxRoots,
  type SandboxRootSource
} from "../sandbox-roots.js";

export type WriteTargetProfile = "author" | "edit" | "entry";

export interface WriteTargetContext extends SandboxRootSource {
  workspaceRoot: string;
  /** Chat session marker: deliverable redirect + folder-named artifact entries. */
  deliverableScope?: ChatDeliverableScope | null | undefined;
  /** Active skill owns visual output — no artifacts/ redirect. */
  skillOwnsOutput?: boolean | undefined;
}

export interface WriteTarget {
  /**
   * Path after redirects — what writers touch and results report: relative
   * to the workspace root (the chat session root in chat mode), absolute for
   * a write grant.
   */
  path: string;
  redirect?: PathRedirect;
}

function normalizeArtifact(
  pathValue: string,
  content: string | undefined,
  ctx: WriteTargetContext
): string {
  if (!isArtifactsWorkspacePath(pathValue)) return pathValue;
  // Only chat deliverables get folder-named entries; code mode keeps the project's names.
  const naming = ctx.deliverableScope
    ? artifactNamingOnDisk(ctx.workspaceRoot, ctx)
    : { keepGenericEntry: true };
  return normalizeArtifactRequestedPath(pathValue, content, naming);
}

/**
 * A path of a unit this chat kept in the project writes to its library place
 * (`chat-kept.ts`): never a second, divergent copy under `artifacts/`.
 */
function followKept(target: WriteTarget, ctx: WriteTargetContext, asked: string): WriteTarget {
  const kept = keptLocation(ctx.workspaceRoot, target.path);
  const root = kept
    ? resolveWriteSandboxRoots(ctx).find((candidate) => kept.abs.startsWith(candidate + path.sep))
    : undefined;
  if (!kept || !root) return target;
  const resolved = kept.abs.split(path.sep).join("/");
  return { path: resolved, redirect: { from: asked, to: resolved, via: "project-library" } };
}

export function resolveWriteTarget(
  requested: string,
  ctx: WriteTargetContext,
  profile: WriteTargetProfile,
  content?: string
): WriteTarget {
  if (profile === "entry") return resolveUnkept(requested, ctx, profile, content);
  return followKept(resolveUnkept(requested, ctx, profile, content), ctx, requested);
}

function resolveUnkept(
  requested: string,
  ctx: WriteTargetContext,
  profile: WriteTargetProfile,
  content?: string
): WriteTarget {
  if (profile === "author") {
    const redirected = resolveChatDeliverableWritePath(requested, {
      deliverableScope: ctx.deliverableScope ?? null,
      skillOwnsOutput: ctx.skillOwnsOutput === true,
      workspaceRoot: ctx.workspaceRoot,
      workingFolder: primaryWriteGrantPath(ctx)
    });
    const target = normalizeArtifact(redirected.path, content, ctx);
    if (!redirected.redirected || !redirected.from) return { path: target };
    return {
      path: target,
      redirect: { from: redirected.from, to: target, via: redirected.via ?? "artifacts" }
    };
  }
  const mapped =
    mapPathToWorkingFolder(requested, primaryWriteGrantPath(ctx), ctx.workspaceRoot) ?? requested;
  return { path: profile === "edit" ? normalizeArtifact(mapped, content, ctx) : mapped };
}

/** Extra roots a write may land in (the write grants — never read-only ones). */
export function writeTargetRoots(ctx: WriteTargetContext): string[] {
  return resolveWriteSandboxRoots(ctx);
}

/**
 * Resolve AND validate as a mutation (sandbox + protected targets under any
 * spelling). Throws the same error the handler would.
 */
export function resolveValidatedWriteTarget(
  requested: string,
  ctx: WriteTargetContext,
  profile: WriteTargetProfile,
  content?: string
): WriteTarget & { absPath: string } {
  const target = resolveWriteTarget(requested, ctx, profile, content);
  const absPath = validateWriteTarget(ctx.workspaceRoot, target.path, writeTargetRoots(ctx));
  return { ...target, absPath };
}

export interface DeliverableFileTarget {
  /** Physical file to write. */
  abs: string;
  /** Model-facing path (results, messages, writtenPaths). */
  rel: string;
  /** Subject for the checkpoint sink (workspace-relative or absolute). */
  checkpointPath: string;
  /** Where the Office spec sidecar lives for this file. */
  sidecarAbs: string;
  /** Checkpoint subject for the sidecar. */
  sidecarCheckpointPath: string;
  /** Written into a user write grant (the chat working folder). */
  inWriteGrant: boolean;
  /** Where the file landed instead of the requested path (artifacts/ redirect, or a name a user's file already holds). */
  redirect?: PathRedirect;
}

export interface DeliverableFileTargetOptions {
  /** The model named the path (false: the handler derived a default name). */
  explicit: boolean;
  /** create writes a new file (collision-safe in a grant); update edits in place. */
  mode: "create" | "update";
}

const OFFICE_SIDECAR_STORE = ".mokun/office-sidecars";

function hashedSidecar(workspaceRoot: string, abs: string): { abs: string; rel: string } {
  const digest = createHash("sha1").update(path.resolve(abs)).digest("hex").slice(0, 20);
  const rel = `${OFFICE_SIDECAR_STORE}/${digest}.spec.json`;
  return { abs: path.join(workspaceRoot, rel), rel };
}

/** Where a deliverable's spec sidecar may live (its `.mokun/specs/`, then the hashed chat store). */
export function officeSidecarCandidates(workspaceRoot: string, abs: string): string[] {
  return [officeSidecarPath(abs), hashedSidecar(workspaceRoot, abs).abs];
}

function collisionFreePath(abs: string, isOwn: (candidate: string) => boolean): string {
  if (!existsSync(abs) || isOwn(abs)) return abs;
  const ext = path.extname(abs);
  const stem = abs.slice(0, abs.length - ext.length);
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${stem} (${n})${ext}`;
    if (!existsSync(candidate) || isOwn(candidate)) return candidate;
  }
  throw new Error(`Could not find a free file name next to ${abs}.`);
}

/**
 * Target of a deliverable file writer (docx/xlsx/pptx creators). With a write
 * grant, output defaults into the working folder (`<folder>/<name>.ext`) and a
 * new file never overwrites a user's file (collision rename); an explicit
 * `artifacts/` path — or no grant at all — keeps today's artifacts target.
 * Sidecars of folder outputs live in the chat store, not in the user's folder.
 */
export function resolveDeliverableFileTarget(
  requested: string,
  ctx: WriteTargetContext,
  options: DeliverableFileTargetOptions
): DeliverableFileTarget {
  const folder = primaryWriteGrantPath(ctx);
  const logical = toWorkspaceRelativePath(requested, ctx.workspaceRoot);
  const wantsArtifacts = logical === "artifacts" || logical.startsWith("artifacts/");
  let folderAbs: string | null = null;
  if (folder && !wantsArtifacts && ctx.skillOwnsOutput !== true) {
    folderAbs = options.explicit
      ? mapPathToWorkingFolder(requested, folder, ctx.workspaceRoot)
      : path.join(folder, path.basename(logical));
  }
  if (!folderAbs) {
    const artifact = resolveArtifactPath(ctx.workspaceRoot, requested, ctx);
    const toPhysicalRel = (abs: string) =>
      path.relative(ctx.workspaceRoot, abs).split(path.sep).join("/");
    const sidecarAbs = officeSidecarPath(artifact.abs);
    // Said, not silent: a model told only the new path moved the file back out
    // of artifacts/.
    const redirected =
      options.explicit &&
      !wantsArtifacts &&
      artifact.rel !== logical &&
      isArtifactsWorkspacePath(artifact.rel);
    return {
      abs: artifact.abs,
      rel: artifact.rel,
      checkpointPath: toPhysicalRel(artifact.abs),
      sidecarAbs,
      sidecarCheckpointPath: toPhysicalRel(sidecarAbs),
      inWriteGrant: false,
      ...(redirected
        ? { redirect: { from: logical, to: artifact.rel, via: "artifacts" as const } }
        : {})
    };
  }
  const validated = validateWriteTarget(ctx.workspaceRoot, folderAbs, writeTargetRoots(ctx));
  const isOwn = (candidate: string) => existsSync(hashedSidecar(ctx.workspaceRoot, candidate).abs);
  const abs = options.mode === "create" ? collisionFreePath(validated, isOwn) : validated;
  const sidecar = hashedSidecar(ctx.workspaceRoot, abs);
  const rel = displayGrantedPath(abs, ctx);
  return {
    abs,
    rel,
    checkpointPath: abs,
    sidecarAbs: sidecar.abs,
    sidecarCheckpointPath: sidecar.rel,
    inWriteGrant: true,
    ...(abs !== validated
      ? {
          redirect: {
            from: displayGrantedPath(validated, ctx),
            to: rel,
            via: "name-taken" as const
          }
        }
      : {})
  };
}
