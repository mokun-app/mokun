import { existsSync, type Stats } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { isEscapingRelative } from "@mokun/core";
import { keptLocation } from "../../../chat/chat-kept.js";
import { artifactsRootOf, CHAT_LIBRARY_DIR } from "../../../chat/chat-session-layout.js";
import { resolveWorkspaceToolPath } from "../../../workspace/workspace-path-resolve.js";
import { validateSandbox } from "../../../workspace/guards.js";
import {
  artifactFolderEntryCandidates,
  artifactReadPathCandidates,
  deriveArtifactPathFromContent,
  normalizeHtmlArtifactRequestedPath,
  type ArtifactNamingOptions
} from "./artifact-path-utils.js";
import { resolveWorkspaceGrants, type SandboxRootSource } from "./sandbox-roots.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

const OUTSIDE_ARTIFACTS = "artifact path must stay under artifacts/ or the project library";

/**
 * A lexical check of an artifact path is not an identity: the sandboxed shell
 * can leave `artifacts/x.md -> ~/.zshrc` or `artifacts/assets -> ~/.ssh` behind,
 * and the host-side artifact writers run unsandboxed. Containment is decided on
 * the resolved file system object, by the guard the workspace writers use, and
 * must hold against every given root. A link that stays inside is fine; a
 * dangling one refuses.
 */
export function assertCanonicallyInside(abs: string, ...roots: string[]): void {
  try {
    for (const root of roots) validateSandbox(root, abs);
  } catch {
    throw new Error(OUTSIDE_ARTIFACTS);
  }
}

/**
 * A metadata file derived next to an artifact (`<dir>/.mokun/…`: sidecar, spec,
 * manifest, versions) must not reach outside the artifact's own directory
 * through a link planted at `.mokun`.
 */
export function assertBesideArtifact(artifactAbs: string, derivedAbs: string): void {
  assertCanonicallyInside(derivedAbs, path.dirname(artifactAbs));
}

/** Project-library grants: promoted artifacts the artifact tools may read and edit in place. */
export function libraryRoots(grants: SandboxRootSource): string[] {
  return resolveWorkspaceGrants(grants)
    .filter((grant) => grant.origin === "project-library" && grant.access === "write")
    .map((grant) => grant.path);
}

/**
 * Resolve an artifact path: `artifacts/…` (or a bare `x/y.html`) under the
 * workspace root — the chat session root in chat mode — or an absolute path
 * inside the project library. `rel` is what results report: workspace-relative
 * for `artifacts/`, absolute for the library. A path of a unit this chat kept
 * in the project resolves to its library place, so no write recreates the old one.
 */
export function resolveArtifactPath(
  workspaceRoot: string,
  requestedPath: unknown,
  grants: SandboxRootSource = {}
): { abs: string; rel: string } {
  const raw = typeof requestedPath === "string" ? requestedPath.trim() : "";
  if (!raw) throw new Error("artifact path is required");
  // `library/<entry>/…` is the form the clients and the Library page use for a
  // promoted artifact; it names the project library, not `artifacts/library/`.
  const libraryRef = raw.replace(/\\/g, "/").split("/").filter(Boolean);
  const libraryRoot = libraryRoots(grants)[0];
  const classified =
    libraryRoot && libraryRef[0] === CHAT_LIBRARY_DIR && !path.isAbsolute(raw)
      ? ({ kind: "outside", absolute: path.join(libraryRoot, ...libraryRef.slice(1)) } as const)
      : resolveWorkspaceToolPath(raw, workspaceRoot);
  if (classified.kind === "outside") {
    const abs = path.resolve(classified.absolute);
    const grantRoot = libraryRoots(grants).find((root) => {
      const rel = path.relative(root, abs);
      return rel !== "" && !isEscapingRelative(rel);
    });
    if (!grantRoot) throw new Error(OUTSIDE_ARTIFACTS);
    assertCanonicallyInside(abs, grantRoot);
    return { abs, rel: abs.split(path.sep).join("/") };
  }
  const posixRaw = classified.relative.replace(/\\/g, "/");
  const logicalSuffix =
    posixRaw === "artifacts"
      ? ""
      : posixRaw.startsWith("artifacts/")
        ? posixRaw.slice("artifacts/".length)
        : posixRaw;
  if (
    logicalSuffix.split("/").includes("..") ||
    path.posix.isAbsolute(logicalSuffix) ||
    logicalSuffix.startsWith("/")
  ) {
    throw new Error(OUTSIDE_ARTIFACTS);
  }
  const artifactsRoot = artifactsRootOf(workspaceRoot);
  const abs = logicalSuffix
    ? path.join(artifactsRoot, ...logicalSuffix.split("/").filter(Boolean))
    : artifactsRoot;
  const resolved = path.resolve(abs);
  const relToRoot = path.relative(path.resolve(artifactsRoot), resolved);
  if (isEscapingRelative(relToRoot)) {
    throw new Error(OUTSIDE_ARTIFACTS);
  }
  // Both anchors: a linked `artifacts/` itself must still land inside the workspace.
  assertCanonicallyInside(resolved, workspaceRoot, artifactsRoot);
  const rel =
    logicalSuffix === ""
      ? "artifacts"
      : `artifacts/${logicalSuffix.split("/").filter(Boolean).join("/")}`;
  const kept = keptLocation(workspaceRoot, rel);
  const keptRoot = kept
    ? libraryRoots(grants).find((root) => !isEscapingRelative(path.relative(root, kept.abs)))
    : undefined;
  if (kept && keptRoot) {
    assertCanonicallyInside(kept.abs, keptRoot);
    return { abs: kept.abs, rel: kept.abs.split(path.sep).join("/") };
  }
  return { abs: resolved, rel };
}

export function coerceArtifactSpec(value: unknown, fieldName: string): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      throw new Error(`${fieldName} must be an object or a JSON object string`);
    }
    throw new Error(`${fieldName} must be an object or a JSON object string`);
  }
  return {};
}

/** Naming options that keep an existing artifact file's name. */
export function artifactNamingOnDisk(
  workspaceRoot: string,
  grants: SandboxRootSource = {}
): ArtifactNamingOptions {
  return {
    exists: (logicalPath) => {
      try {
        return existsSync(resolveArtifactPath(workspaceRoot, logicalPath, grants).abs);
      } catch (error) {
        noteSuppressedError("artifact-resolve.exists", error, "probe");
        // An invalid path exists nowhere; the write itself reports why it is invalid.
        return false;
      }
    }
  };
}

/** Derive HTML artifact path when the model omits `path` (same class as create_artifact). */
export function resolveSpecArtifactRequestedPath(
  args: Record<string, unknown>,
  fallbackTitle: string,
  naming: ArtifactNamingOptions = {}
): string {
  const requested = typeof args.path === "string" ? args.path.trim() : "";
  if (requested) return normalizeHtmlArtifactRequestedPath(requested, naming);
  const title =
    (typeof args.title === "string" && args.title.trim()) || fallbackTitle || "artifact";
  return deriveArtifactPathFromContent(`<html><title>${title}</title></html>`, title, naming);
}

async function statOrNull(abs: string): Promise<Stats | null> {
  try {
    return await stat(abs);
  } catch (error) {
    noteSuppressedError("artifact-resolve.statOrNull", error, "probe");
    return null;
  }
}

export async function resolveArtifactPathForRead(
  workspaceRoot: string,
  requestedPath: unknown,
  grants: SandboxRootSource = {}
): Promise<{ abs: string; rel: string }> {
  const raw = typeof requestedPath === "string" ? requestedPath.trim() : "";
  const candidates = raw ? artifactReadPathCandidates(raw) : [""];

  for (const candidate of candidates) {
    const resolved = resolveArtifactPath(workspaceRoot, candidate, grants);
    const info = await statOrNull(resolved.abs);
    if (!info) continue;
    if (!info.isDirectory()) return resolved;
    for (const entryName of artifactFolderEntryCandidates(path.basename(resolved.abs))) {
      const entry = resolveArtifactPath(workspaceRoot, path.join(resolved.rel, entryName), grants);
      if (await statOrNull(entry.abs)) return entry;
    }
  }

  return resolveArtifactPath(workspaceRoot, requestedPath, grants);
}
