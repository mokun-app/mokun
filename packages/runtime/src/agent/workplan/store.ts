import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import {
  readVersionedStore,
  readVersionedStoreOutcome,
  readVersionedStoreOutcomeSync,
  writeVersionedStore,
  writeVersionedStoreSync,
  type VersionedReadOutcome
} from "../../utils/storage-kit.js";
import type { Requirement } from "../evidence/types.js";
import type { HarnessCheckName } from "../slice-acceptance.js";
import { WORKPLAN_REL, type Workplan, type WorkplanEpoch, type WorkplanScope } from "./types.js";
import { isRecord } from "../../utils/unknown-record.js";
import { followedRoot } from "../../project-state/project-state-dir.js";
import { mokunConfigDir } from "../../tools/document/config-dir.js";
import {
  RESTORED_ROOT_FILE,
  restoredWorkplansDir,
  sweepStaleRestoredWorkplans,
  stagedRootMatches
} from "./restored-workplans.js";
import { openHarnessOwnedDirSync } from "../../tools/workspace-write/harness-fs.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Envelope version of the storage-kit wrapper.
 * Bumped 2 → 3 so the migrate hook can lift inner Workplan schemaVersion 1 → 2.
 * @provenance contract
 */
const STORE_VERSION = 3;

export function emptyWorkplan(): Workplan {
  return { schemaVersion: 2, activeEpochId: null, epochs: [] };
}

const WORKPLAN_STATUSES = new Set(["active", "completed", "superseded"]);
const STEP_STATUSES = new Set(["pending", "active", "done", "cancelled"]);
const HARNESS_CHECKS = new Set<HarnessCheckName>([
  "workspace_consistency_check",
  "workspace_contract_check",
  "workspace_integration_check",
  "workspace_asset_integration_check",
  "workspace_standalone_html_policy",
  "workspace_web_smoke",
  "workspace_browser_verify",
  "behavioral_verify",
  "workspace_verify_project",
  "workspace_package_security_check",
  "workspace_quality_scan",
  "workspace_perf_scan"
]);

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

function isRequirement(value: unknown): value is Requirement {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isStringArray(value.subject) &&
    isStringArray(value.checkRefs) &&
    (value.origin === "user" || value.origin === "harness" || value.origin === "model")
  );
}

function isWorkplanStep(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (!isString(value.id) || !isString(value.title)) return false;
  if (!Array.isArray(value.requirements) || !value.requirements.every(isRequirement)) return false;
  if (value.notes !== undefined && !isStringArray(value.notes)) return false;
  if (value.allowedPatterns !== undefined && !isStringArray(value.allowedPatterns)) return false;
  if (value.acceptanceChecks !== undefined && !isStringArray(value.acceptanceChecks)) return false;
  if (
    value.requiredHarnessChecks !== undefined &&
    (!Array.isArray(value.requiredHarnessChecks) ||
      !value.requiredHarnessChecks.every(
        (check): check is HarnessCheckName =>
          isString(check) && HARNESS_CHECKS.has(check as HarnessCheckName)
      ))
  ) {
    return false;
  }
  return value.status === undefined || (isString(value.status) && STEP_STATUSES.has(value.status));
}

function isWorkplanEpoch(value: unknown): value is WorkplanEpoch {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.goal) &&
    isString(value.openedAt) &&
    isString(value.updatedAt) &&
    isString(value.status) &&
    WORKPLAN_STATUSES.has(value.status) &&
    Array.isArray(value.steps) &&
    value.steps.every(isWorkplanStep) &&
    Array.isArray(value.layout) &&
    value.layout.every(
      (layout) =>
        isRecord(layout) &&
        isString(layout.path) &&
        (layout.role === undefined || isString(layout.role)) &&
        (layout.note === undefined || isString(layout.note)) &&
        (layout.package === undefined || isString(layout.package))
    ) &&
    isStringArray(value.conventions) &&
    (value.migratedFrom === undefined || isStringArray(value.migratedFrom)) &&
    (value.activeStepId === undefined || isString(value.activeStepId)) &&
    (value.specSources === undefined || isStringArray(value.specSources))
  );
}

function isWorkplanShape(
  value: unknown
): value is { schemaVersion: number; activeEpochId: string | null; epochs: WorkplanEpoch[] } {
  return (
    isRecord(value) &&
    (value.schemaVersion === 1 || value.schemaVersion === 2) &&
    (value.activeEpochId === null || isString(value.activeEpochId)) &&
    Array.isArray(value.epochs) &&
    value.epochs.every(isWorkplanEpoch)
  );
}

function isWorkplan(value: unknown): value is Workplan {
  return isWorkplanShape(value) && value.schemaVersion === 2;
}

/** Lift inner schemaVersion 1 → 2 (optional slice/plan fields default absent). */
export function migrateWorkplanInner(
  workplan:
    | Workplan
    | { schemaVersion?: number; epochs: WorkplanEpoch[]; activeEpochId: string | null }
): Workplan {
  if (!isWorkplanShape(workplan)) throw new Error("Invalid workplan payload");
  if (workplan.schemaVersion === 2 && isWorkplan(workplan)) return workplan;
  return {
    schemaVersion: 2,
    activeEpochId: workplan.activeEpochId,
    epochs: workplan.epochs.map((epoch) => ({
      ...epoch,
      steps: epoch.steps.map((step) => ({ ...step }))
    }))
  };
}

/**
 * Storage-kit migrate: envelope v1 inlined the Workplan; v2 wrapped it under `data`.
 * Both are lifted to inner schemaVersion 2.
 */
export function migrateWorkplanPayload(
  payload: Record<string, unknown>,
  fromVersion: number
): Workplan | null {
  let candidate: unknown = null;
  if (fromVersion <= 1 && isWorkplanShape(payload)) {
    candidate = payload;
  } else if (payload.data !== undefined) {
    candidate = payload.data;
  } else if (isWorkplanShape(payload)) {
    candidate = payload;
  }
  if (!isWorkplanShape(candidate)) return null;
  try {
    return migrateWorkplanInner(candidate);
  } catch (error) {
    noteSuppressedError("store.migrateWorkplanPayload", error, "probe");
    return null;
  }
}

/** A conversation's task-state folder in a workspace (`.mokun/sessions/<sid>/`). */
export function sessionTaskStateDir(workspaceRoot: string, sessionId: string): string {
  const safe = sessionId.trim().replace(/[^A-Za-z0-9._-]/g, "_");
  return path.join(workspaceRoot, ".mokun", "sessions", safe);
}

/** Creates the folder holding the plan without following a link planted at `.mokun`. */
function ensureWorkplanDir(scope: WorkplanScope): void {
  const dir = path.relative(scope.workspaceRoot, path.dirname(workplanPath(scope)));
  openHarnessOwnedDirSync(scope.workspaceRoot, dir);
}

/** The one place a workplan path is decided: per conversation, legacy for `sessionId: ""`. */
export function workplanPath(scope: WorkplanScope): string {
  if (!scope.sessionId.trim()) return path.join(scope.workspaceRoot, WORKPLAN_REL);
  return path.join(sessionTaskStateDir(scope.workspaceRoot, scope.sessionId), "workplan.json");
}

/**
 * Drop a finished conversation's task state (session deleted, headless run
 * over). Only a real folder under the workspace's own `.mokun/sessions/` is
 * removed — a symlinked one is left alone. Never touches the legacy root file.
 */
export function removeSessionTaskState(workspaceRoot: string, sessionId: string): void {
  if (!sessionId.trim()) return;
  const dir = sessionTaskStateDir(workspaceRoot, sessionId);
  if (!existsSync(dir)) return;
  try {
    const expected = sessionTaskStateDir(realpathSync(workspaceRoot), sessionId);
    if (realpathSync(dir) !== expected) return;
    rmSync(dir, { recursive: true, force: true });
  } catch (error) {
    console.warn(`[workplan] could not remove session task state ${dir}:`, error);
  }
}

/**
 * Plans written before they were per conversation sit at the project path.
 * The first conversation that loads a plan adopts that file (a move, so no
 * second chat inherits the same active epoch); later ones start empty.
 */
/** Removes a staged folder once no plan is left in it; `root.json` alone is not a plan. */
function pruneStagedDir(dir: string): void {
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const child = path.join(dir, entry.name);
      if (entry.isDirectory()) pruneStagedDir(child);
    }
    const left = readdirSync(dir);
    if (left.length === 0 || (left.length === 1 && left[0] === RESTORED_ROOT_FILE)) {
      rmSync(path.join(dir, RESTORED_ROOT_FILE), { force: true });
      rmdirSync(dir);
    }
  } catch (error) {
    noteSuppressedError("store.pruneStagedDir", error, "best-effort");
  }
}

/**
 * A backup restore stages the plans of project folders it did not know
 * (`restored-workplans.ts`). The user restored their own backup and now opens
 * that folder: the plan the conversation would load, and the legacy root one,
 * move in once, through the same validation and the harness-owned folder
 * check, and the staged copy goes.
 */
const sweptConfigDirs = new Set<string>();

function adoptRestoredWorkplans(scope: WorkplanScope): void {
  const root = followedRoot(scope.workspaceRoot);
  const configDir = mokunConfigDir();
  if (!sweptConfigDirs.has(configDir)) {
    sweptConfigDirs.add(configDir);
    sweepStaleRestoredWorkplans(configDir);
  }
  const stagedDir = restoredWorkplansDir(configDir, root);
  if (!existsSync(stagedDir) || !stagedRootMatches(stagedDir, root)) return;
  const rels = new Set([
    path.relative(scope.workspaceRoot, workplanPath(scope)).split(path.sep).join("/"),
    WORKPLAN_REL
  ]);
  for (const rel of rels) {
    const staged = path.join(stagedDir, ...rel.split("/"));
    const dest = path.join(root, ...rel.split("/"));
    if (!existsSync(staged) || existsSync(dest)) continue;
    try {
      const text = readFileSync(staged, "utf8");
      const parsed: unknown = JSON.parse(text);
      if (!isRecord(parsed) || migrateWorkplanPayload(parsed, 2) === null) continue;
      openHarnessOwnedDirSync(root, path.posix.dirname(rel));
      writeFileSync(dest, text, { encoding: "utf8", flag: "wx" });
      rmSync(staged);
    } catch (error) {
      noteSuppressedError("store.adoptRestoredWorkplans", error, "best-effort");
    }
  }
  pruneStagedDir(stagedDir);
}

function adoptLegacyWorkplan(scope: WorkplanScope): string {
  const target = workplanPath(scope);
  if (!existsSync(target)) adoptRestoredWorkplans(scope);
  if (!scope.sessionId.trim() || existsSync(target)) return target;
  const legacy = path.join(scope.workspaceRoot, WORKPLAN_REL);
  if (!existsSync(legacy)) return target;
  try {
    ensureWorkplanDir(scope);
    renameSync(legacy, target);
  } catch (error) {
    // Another conversation adopted it first (or the move failed): start empty.
    console.warn(`[workplan] legacy plan not adopted: ${unknownErrorMessage(error)}`);
  }
  return target;
}

export async function loadWorkplan(scope: WorkplanScope): Promise<Workplan | null> {
  return readVersionedStore<Workplan>(adoptLegacyWorkplan(scope), {
    schemaVersion: STORE_VERSION,
    dataSchemaVersion: 2,
    validate: isWorkplan,
    migrate: migrateWorkplanPayload
  });
}

const storedWorkplanOptions = {
  dataSchemaVersion: 2,
  validate: isWorkplan,
  migrate: migrateWorkplanPayload
} as const;

/** True when the file is a JSON record written under an older storage envelope than the current one. */
export function workplanEnvelopeIsOlder(file: string): boolean {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return (
      isRecord(parsed) &&
      typeof parsed.schemaVersion === "number" &&
      parsed.schemaVersion < STORE_VERSION
    );
  } catch (error) {
    noteSuppressedError("store.workplanEnvelopeIsOlder", error, "probe");
    return false;
  }
}

/**
 * Rewrite a stored plan under the current envelope. A file that is missing,
 * newer, unreadable or not a plan is left as it is (`unreadable`).
 */
export function upgradeWorkplanFile(file: string): "current" | "upgraded" | "unreadable" {
  const outcome = readVersionedStoreOutcomeSync<Workplan>(file, {
    schemaVersion: STORE_VERSION,
    ...storedWorkplanOptions
  });
  if (outcome.state !== "ok") return "unreadable";
  if (!workplanEnvelopeIsOlder(file)) return "current";
  writeVersionedStoreSync(
    file,
    STORE_VERSION,
    migrateWorkplanInner(outcome.data),
    storedWorkplanOptions
  );
  return "upgraded";
}

export type LoadWorkplanOutcome = VersionedReadOutcome<Workplan>;

/**
 * Distinguishing load: only `missing` authorizes a fresh-init write.
 * `incompatible` (newer schema / unmigratable legacy) and `io` must NOT be
 * collapsed into an empty workplan — an older build must never replace newer
 * or foreign data with an empty store.
 */
export async function loadWorkplanOutcome(scope: WorkplanScope): Promise<LoadWorkplanOutcome> {
  return readVersionedStoreOutcome<Workplan>(adoptLegacyWorkplan(scope), {
    schemaVersion: STORE_VERSION,
    dataSchemaVersion: 2,
    validate: isWorkplan,
    migrate: migrateWorkplanPayload
  });
}

/** Guarded save: refuses to replace a newer on-disk schema version. */
export async function saveWorkplan(scope: WorkplanScope, workplan: Workplan): Promise<void> {
  const normalized = migrateWorkplanInner(workplan);
  ensureWorkplanDir(scope);
  await writeVersionedStore(workplanPath(scope), STORE_VERSION, normalized, {
    dataSchemaVersion: 2,
    validate: isWorkplan,
    migrate: migrateWorkplanPayload
  });
}

export function activeWorkplanEpoch(workplan: Workplan): WorkplanEpoch | null {
  if (!workplan.activeEpochId) return null;
  return workplan.epochs.find((epoch) => epoch.id === workplan.activeEpochId) ?? null;
}

export function upsertWorkplanEpoch(workplan: Workplan, epoch: WorkplanEpoch): Workplan {
  const index = workplan.epochs.findIndex((candidate) => candidate.id === epoch.id);
  const epochs = [...workplan.epochs];
  if (index >= 0) epochs[index] = epoch;
  else epochs.push(epoch);
  return { ...workplan, schemaVersion: 2, activeEpochId: epoch.id, epochs };
}
