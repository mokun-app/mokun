/**
 * Workplan progress projection — display/prompt only.
 *
 * Foundation/structure step status should move when the world changes (files
 * appear), not only when the model remembers `complete_step`. Verify steps
 * stay evidence-owned — this plane never marks them done.
 */

import { existsSync } from "node:fs";
import path from "node:path";

import type { WorkplanEpoch, WorkplanStep } from "./types.js";
import { stepHasSliceFields } from "./slice-view.js";
import { ECOSYSTEM_ROOT_MANIFESTS } from "../project-map/stack-detection.js";
import { BUILD_PHASE_NOTES, VERIFY_PHASE_NOTES } from "./phase.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

export type ProjectedStepStatus = "pending" | "active" | "done" | "cancelled";

export interface ProjectWorkplanProgressOptions {
  epoch: WorkplanEpoch;
  workspaceRoot: string;
  filesModifiedThisSession?: Iterable<string>;
  /** Injected for tests — defaults to existsSync under workspaceRoot. */
  pathExists?: (relativePath: string) => boolean;
}

function notesOf(step: WorkplanStep): string[] {
  return (step.notes ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean);
}

function isVerifyStep(step: WorkplanStep): boolean {
  const notes = notesOf(step);
  return (
    notes.some((n) => VERIFY_PHASE_NOTES.has(n)) && !notes.some((n) => BUILD_PHASE_NOTES.has(n))
  );
}

function defaultPathExists(workspaceRoot: string, relativePath: string): boolean {
  try {
    const root = path.resolve(workspaceRoot);
    const target = path.resolve(root, relativePath);
    if (target !== root && !target.startsWith(`${root}${path.sep}`)) return false;
    return existsSync(target);
  } catch (error) {
    noteSuppressedError("progress-projection.defaultPathExists", error, "probe");
    return false;
  }
}

/** A title token that names a file: it has a path separator or a file extension (language-free structure). */
function looksLikePath(token: string): boolean {
  return /[\\/]/.test(token) || /^[^.\s]+\.[A-Za-z0-9]{1,8}$/.test(token);
}

/** The first file path a structure step's title names, in whatever language the title is written. */
export function pathFromStructureStepTitle(title: string): string | undefined {
  const tokens = title.split(/[\s()（）[\]`"'“”‘’,，、]+/).map((t) => trimTrailing(t, ":;。."));
  return tokens.find((token) => token && looksLikePath(token));
}

function projectStructureStep(
  step: WorkplanStep,
  exists: (rel: string) => boolean,
  modified: Set<string>
): ProjectedStepStatus | undefined {
  if (!notesOf(step).includes("structure") && !step.id.startsWith("map-")) {
    return undefined;
  }
  const rel = pathFromStructureStepTitle(step.title)?.replace(/\\/g, "/");
  if (!rel) return undefined;
  if (exists(rel) || modified.has(rel)) return "done";
  return step.status === "active" ? "active" : "pending";
}

/** Lockfiles that signal deps installed — npm plus Cargo/Go/Python/Swift/Ruby. */
const DEPS_LOCK_SIGNALS = [
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "Cargo.lock",
  "go.sum",
  "poetry.lock",
  "Pipfile.lock",
  "Package.resolved",
  "Gemfile.lock"
] as const;

/**
 * Node scaffold often lands as package.json + tsconfig together — require ≥2.
 * Ecosystem root manifests alone are enough (Rust/Go/Python/Swift/Ruby greenfield
 * without package.json must still project scaffold progress).
 */
const NODE_SCAFFOLD_SIGNALS = ["package.json", "tsconfig.json", "tsconfig.base.json"] as const;

function anyPathPresent(
  paths: readonly string[],
  exists: (rel: string) => boolean,
  modified: Set<string>
): boolean {
  return paths.some((rel) => exists(rel) || modified.has(rel));
}

function countPresent(
  paths: readonly string[],
  exists: (rel: string) => boolean,
  modified: Set<string>
): number {
  return paths.filter((rel) => exists(rel) || modified.has(rel)).length;
}

function projectFoundationStep(
  step: WorkplanStep,
  exists: (rel: string) => boolean,
  modified: Set<string>
): ProjectedStepStatus | undefined {
  const notes = notesOf(step);
  const id = step.id.toLowerCase();

  if (notes.includes("deps") || id === "deps") {
    if (anyPathPresent(DEPS_LOCK_SIGNALS, exists, modified)) {
      return "done";
    }
    return step.status === "active" ? "active" : "pending";
  }

  if (!notes.includes("foundation") && id !== "scaffold") return undefined;

  const nodeHits = countPresent(NODE_SCAFFOLD_SIGNALS, exists, modified);
  const ecosystemHit = anyPathPresent(ECOSYSTEM_ROOT_MANIFESTS, exists, modified);
  if (ecosystemHit || nodeHits >= 2) return "done";
  if (nodeHits === 1) return "active";
  return step.status === "active" ? "active" : "pending";
}

/**
 * Derive display statuses for plan steps. Authored `step.status` remains the
 * fallback when projection has no signal. Verify steps are never projected done.
 */
export function projectWorkplanStepStatuses(
  options: ProjectWorkplanProgressOptions
): Map<string, ProjectedStepStatus> {
  const exists =
    options.pathExists ?? ((rel: string) => defaultPathExists(options.workspaceRoot, rel));
  const modified = new Set(
    [...(options.filesModifiedThisSession ?? [])].map((p) => p.replace(/\\/g, "/"))
  );
  const out = new Map<string, ProjectedStepStatus>();

  for (const step of options.epoch.steps) {
    if (stepHasSliceFields(step)) continue;
    // Dropped work stays dropped whatever the disk shows.
    if (step.status === "cancelled") {
      out.set(step.id, "cancelled");
      continue;
    }
    if (isVerifyStep(step)) {
      if (step.status === "done" || step.status === "active" || step.status === "pending") {
        out.set(step.id, step.status);
      }
      continue;
    }

    const structure = projectStructureStep(step, exists, modified);
    if (structure) {
      out.set(step.id, structure);
      continue;
    }

    const foundation = projectFoundationStep(step, exists, modified);
    if (foundation) {
      out.set(step.id, foundation);
      continue;
    }

    if (step.status === "done" || step.status === "active" || step.status === "pending") {
      out.set(step.id, step.status);
    }
  }

  return out;
}

/** True when projection moved any foundation/structure step past authored pending. */
export function hasProjectedBuildProgress(
  epoch: WorkplanEpoch,
  projected: Map<string, ProjectedStepStatus>
): boolean {
  for (const step of epoch.steps) {
    if (stepHasSliceFields(step) || isVerifyStep(step)) continue;
    const proj = projected.get(step.id);
    if (!proj) continue;
    if (proj === "done" || proj === "active") {
      if (step.status !== "done") return true;
    }
  }
  return false;
}
