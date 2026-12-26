/**
 * Incognito chats — the one owner of "this conversation leaves nothing behind".
 *
 * An incognito chat never gets a session record (the host skips every save),
 * so it never shows up in the sidebar, search or a backup. Everything it does
 * write while it is live — its session root `chats/<id>/` (artifacts, uploads,
 * checkpoints, task state), its traces and its event sidecar — is purged when
 * the chat ends: the user leaves it, deletes it or quits Mokun.
 *
 * A crash or force-quit cannot run that purge, so every live incognito chat
 * has a marker `<configDir>/incognito/<id>.json` naming its project root and
 * the process that owns it. The marker goes last; the next boot sweeps every
 * marker whose process is gone. A peer process (another runtime on the same
 * disk) never purges a chat its owner is still running. A pid alone cannot tell
 * the owner from an unrelated process that was handed the same pid after a
 * reboot, so the marker also records the machine's boot time.
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  unlinkSync
} from "node:fs";
import os from "node:os";
import path from "node:path";

import { deleteSessionRowIn } from "./session-db.js";
import { removeSessionTaskState } from "../agent/workplan/store.js";
import { keepDocumentsOffDisk } from "../tools/document/artifact-cache.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { removeChatSessionTrees, resolveChatSessionTrees } from "./project-deletion.js";
import {
  assertValidSessionId,
  isValidSessionId,
  resolveSessionEventsPath,
  resolveSessionFilePath
} from "../workspace/session-id.js";

export const INCOGNITO_REGISTRY_DIR = "incognito";

interface IncognitoMarker {
  sessionId: string;
  /** The chat project root its session folder lives under. */
  projectRoot: string;
  pid: number;
  createdAt: number;
  /** When the machine booted (ms epoch); absent in markers written before it was recorded. */
  bootTimeMs?: number;
}

/**
 * Wall-clock and uptime readings disagree by seconds; a reboot moves the boot time by far more.
 * @provenance design
 */
const BOOT_TIME_TOLERANCE_MS = 2 * 60 * 1000;

function currentBootTimeMs(): number {
  return Math.round(Date.now() - os.uptime() * 1000);
}

/** The owner's pid may be alive, but not if the machine has rebooted since the marker was written. */
function ownerSurvivedBoot(marker: IncognitoMarker): boolean {
  return (
    marker.bootTimeMs === undefined ||
    Math.abs(currentBootTimeMs() - marker.bootTimeMs) <= BOOT_TIME_TOLERANCE_MS
  );
}

export interface IncognitoPurgeTarget {
  configDir: string;
  sessionId: string;
  projectRoot: string;
  /** Every sessions directory a sidecar of this chat may live in. */
  sessionsDirs: readonly string[];
  /** Host-owned per-session files (e.g. its crash marker). */
  extraFiles?: readonly string[];
}

/** Cached keys carry real paths, so the root is compared in that form. */
function canonicalRoot(root: string): string {
  try {
    return realpathSync(root);
  } catch (error) {
    noteSuppressedError("incognito-sessions.canonicalRoot", error, "probe");
    return root;
  }
}

function markerPath(configDir: string, sessionId: string): string {
  assertValidSessionId(sessionId);
  return path.join(path.resolve(configDir), INCOGNITO_REGISTRY_DIR, `${sessionId}.json`);
}

/** Record a live incognito chat before it can write anything. */
export function registerIncognitoSession(
  configDir: string,
  entry: { sessionId: string; projectRoot: string }
): void {
  const file = markerPath(configDir, entry.sessionId);
  mkdirSync(path.dirname(file), { recursive: true });
  const marker: IncognitoMarker = {
    sessionId: entry.sessionId,
    projectRoot: path.resolve(entry.projectRoot),
    pid: process.pid,
    createdAt: Date.now(),
    bootTimeMs: currentBootTimeMs()
  };
  writeFileAtomic(file, JSON.stringify(marker));
  keepDocumentsOffDisk(chatSessionRoot(canonicalRoot(marker.projectRoot), entry.sessionId));
}

/**
 * Remove everything the chat wrote. `keepMarker` leaves the registry entry for
 * a second pass (a cancelled run may still flush its last trace events).
 */
export function purgeIncognitoSession(
  target: IncognitoPurgeTarget,
  options: { keepMarker?: boolean } = {}
): void {
  const { configDir, sessionId, projectRoot } = target;
  assertValidSessionId(sessionId);
  removeChatSessionTrees(resolveChatSessionTrees(configDir, sessionId, [projectRoot]), configDir);
  removeSessionTaskState(projectRoot, sessionId);
  for (const dir of target.sessionsDirs) {
    // A record must never exist; drop one defensively with the sidecar —
    // the database row is the store, the JSON file only an archive copy.
    deleteSessionRowIn(dir, sessionId);
    unlinkIfPresent(resolveSessionFilePath(dir, sessionId));
    unlinkIfPresent(resolveSessionEventsPath(dir, sessionId));
  }
  for (const file of target.extraFiles ?? []) unlinkIfPresent(file);
  if (!options.keepMarker) unlinkIfPresent(markerPath(configDir, sessionId));
}

/**
 * Boot: purge incognito chats whose owning process is gone (crash, force
 * quit). Returns the purged ids; an entry that fails stays for the next boot.
 */
export function sweepOrphanedIncognitoSessions(options: {
  configDir: string;
  sessionsDirs: readonly string[];
  isProcessAlive: (pid: number) => boolean;
  extraFilesFor?: (sessionId: string) => string[];
}): string[] {
  const dir = path.join(path.resolve(options.configDir), INCOGNITO_REGISTRY_DIR);
  if (!existsSync(dir)) return [];
  const purged: string[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    const sessionId = name.slice(0, -".json".length);
    if (!isValidSessionId(sessionId)) continue;
    const marker = readMarker(path.join(dir, name));
    if (
      marker &&
      marker.pid !== process.pid &&
      ownerSurvivedBoot(marker) &&
      options.isProcessAlive(marker.pid)
    ) {
      continue;
    }
    try {
      if (marker) {
        purgeIncognitoSession({
          configDir: options.configDir,
          sessionId,
          projectRoot: marker.projectRoot,
          sessionsDirs: options.sessionsDirs,
          extraFiles: options.extraFilesFor?.(sessionId) ?? []
        });
      } else {
        // Unreadable marker: its project is unknown — traces and sidecars still go.
        removeChatSessionTrees(
          resolveChatSessionTrees(options.configDir, sessionId, []),
          options.configDir
        );
        for (const sessionsDir of options.sessionsDirs) {
          deleteSessionRowIn(sessionsDir, sessionId);
          unlinkIfPresent(resolveSessionEventsPath(sessionsDir, sessionId));
        }
        unlinkIfPresent(path.join(dir, name));
      }
      purged.push(sessionId);
    } catch (error) {
      console.warn(`[incognito] could not purge ${sessionId}:`, error);
    }
  }
  return purged;
}

function readMarker(file: string): IncognitoMarker | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (
      raw &&
      typeof raw === "object" &&
      "projectRoot" in raw &&
      typeof raw.projectRoot === "string" &&
      path.isAbsolute(raw.projectRoot) &&
      "pid" in raw &&
      typeof raw.pid === "number"
    ) {
      const { bootTimeMs, ...rest } = raw as IncognitoMarker;
      return { ...rest, ...(typeof bootTimeMs === "number" ? { bootTimeMs } : {}) };
    }
  } catch (error) {
    console.debug(`[incognito] unreadable marker ${file}:`, error);
  }
  return null;
}

function unlinkIfPresent(file: string): void {
  try {
    unlinkSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}
