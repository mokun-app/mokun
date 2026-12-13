import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";
import { automationOfLibraryRef } from "./agent-run-layout.js";
import { isRecord } from "../utils/unknown-record.js";
import type { Lineage } from "./artifact-lineage.js";

/**
 * Where a project-library file came from, as one structured fact a client can
 * word without guessing. Derived from what the runtime records: the entry's
 * lineage (a chat that kept or promoted it, a design that was handed off), the
 * agent-runs layout (`agent-run-layout.ts`) and, for a file the user added
 * directly, the marker written at that moment. An entry none of them explains
 * has no origin — never a guess.
 */
export type LibraryOrigin =
  | { kind: "chat"; sessionId: string }
  | { kind: "design"; designProjectId: string; designName: string; folderName?: string }
  | { kind: "automation"; name: string }
  | { kind: "user" };

/** An origin read back from a stored record; undefined when it does not name one of the known kinds with its fields. */
export function parseLibraryOrigin(raw: unknown): LibraryOrigin | undefined {
  if (!isRecord(raw)) return undefined;
  switch (raw.kind) {
    case "chat":
      return typeof raw.sessionId === "string"
        ? { kind: "chat", sessionId: raw.sessionId }
        : undefined;
    case "design":
      return typeof raw.designProjectId === "string" && typeof raw.designName === "string"
        ? {
            kind: "design",
            designProjectId: raw.designProjectId,
            designName: raw.designName,
            ...(typeof raw.folderName === "string" ? { folderName: raw.folderName } : {})
          }
        : undefined;
    case "automation":
      return typeof raw.name === "string" ? { kind: "automation", name: raw.name } : undefined;
    case "user":
      return { kind: "user" };
    default:
      return undefined;
  }
}

const USER_MARKER = path.join(".mokun", "added-by-user.json");

/**
 * Record that the user put the entry at `entryDir` into the library
 * themselves. Whatever record the copied source carried in its own `.mokun/`
 * must not pose as this app's provenance, so that folder starts empty.
 */
export function writeUserAddedMarker(entryDir: string, at: Date = new Date()): void {
  fs.rmSync(path.dirname(path.join(entryDir, USER_MARKER)), { recursive: true, force: true });
  openHarnessOwnedDirSync(entryDir, ".mokun");
  writeFileAtomic(path.join(entryDir, USER_MARKER), JSON.stringify({ at: at.toISOString() }));
}

/** Whether `writeUserAddedMarker` marked the entry. */
export function hasUserAddedMarker(entryDir: string): boolean {
  return fs.existsSync(path.join(entryDir, USER_MARKER));
}

/** The origin of library file `ref`, from the lineage covering it and its entry's marker; undefined when unknown. */
export function libraryOriginOf(input: {
  ref: string;
  lineage: Lineage | null;
  userAdded: boolean;
}): LibraryOrigin | undefined {
  const source = input.lineage?.source;
  if (source?.kind === "chat" && source.sessionId) {
    return { kind: "chat", sessionId: source.sessionId };
  }
  if (source?.kind === "design" && source.projectId && source.title) {
    return {
      kind: "design",
      designProjectId: source.projectId,
      designName: source.title,
      ...(source.folderName ? { folderName: source.folderName } : {})
    };
  }
  const automation = automationOfLibraryRef(input.ref);
  if (automation) return { kind: "automation", name: automation };
  return input.userAdded ? { kind: "user" } : undefined;
}
