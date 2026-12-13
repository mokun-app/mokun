/**
 * Container resources a conversation created itself.
 *
 * A test database the session started with `docker run --name fixture-db-1` is
 * the session's own scratch, so removing it is not the destructive act that
 * `docker rm -f` is for anything else. This ledger is the fact that tells the
 * two apart: in memory only, keyed by conversation, gone when the conversation
 * ends, never read from the model or from output.
 *
 * Written from one place, a settled shell task: it ran after the permission
 * plane let it through, exited 0, and its LITERAL argv created the resource
 * (`owned-resource-commands.ts`). Read as a snapshot into the ask policy
 * (`PermissionAskHostContext.ownedResources`).
 */

import {
  dockerContextName,
  resolveDockerSocketPaths
} from "../tools/shell-sandbox/docker-socket.js";
import { onSessionEnd } from "../utils/session-end.js";
import { resourceChangesOf, type OwnedResource } from "./owned-resource-commands.js";

interface LedgerEntry extends OwnedResource {
  /** Which daemon it was created on; a removal aimed elsewhere is not about this resource. */
  endpoint: string;
}

/**
 * Entries kept per conversation; the oldest fall out first.
 * @provenance cap
 */
const MAX_ENTRIES_PER_SESSION = 256;

const ledger = new Map<string, LedgerEntry[]>();

/** The daemon a plain `docker` / `podman` call from this process reaches. */
function engineEndpoint(): string {
  const { DOCKER_HOST = "", CONTAINER_HOST = "", CONTAINER_CONNECTION = "" } = process.env;
  return [
    DOCKER_HOST,
    dockerContextName(),
    CONTAINER_HOST,
    CONTAINER_CONNECTION,
    ...resolveDockerSocketPaths()
  ].join("|");
}

const same = (a: OwnedResource, b: OwnedResource): boolean =>
  a.engine === b.engine && a.kind === b.kind && a.name === b.name;

/** Resources this conversation created on the daemon in force now. */
export function ownedResourcesOfSession(sessionId: string): OwnedResource[] {
  const entries = ledger.get(sessionId);
  if (!entries?.length) return [];
  const endpoint = engineEndpoint();
  return entries
    .filter((entry) => entry.endpoint === endpoint)
    .map(({ engine, kind, name }) => ({ engine, kind, name }));
}

/** The conversation ended: nothing it created is its to remove any more. */
export function clearOwnedResources(sessionId: string): void {
  ledger.delete(sessionId);
}

onSessionEnd(clearOwnedResources);

function note(sessionId: string, resource: OwnedResource, endpoint: string): void {
  const kept = (ledger.get(sessionId) ?? []).filter((entry) => !same(entry, resource));
  kept.push({ ...resource, endpoint });
  ledger.set(sessionId, kept.slice(-MAX_ENTRIES_PER_SESSION));
}

function forget(sessionId: string, resource: OwnedResource): void {
  const kept = (ledger.get(sessionId) ?? []).filter((entry) => !same(entry, resource));
  if (kept.length > 0) ledger.set(sessionId, kept);
  else ledger.delete(sessionId);
}

/** The slice of a settled shell task the ledger reads. */
export interface SettledShellCommand {
  command: string;
  status: string;
  exitCode?: number | null;
  origin: string;
  owner?: { sessionId?: string };
}

/**
 * Apply what a settled model-started shell task provably did. Only an exit
 * code of 0 makes the chain's steps facts; the user's own terminal never
 * counts.
 */
export function noteSettledShellCommand(task: SettledShellCommand): void {
  const sessionId = task.owner?.sessionId;
  if (!sessionId || task.origin === "inspector") return;
  if (task.status !== "completed" || task.exitCode !== 0) return;
  const changes = resourceChangesOf(task.command);
  if (changes.length === 0) return;
  const endpoint = engineEndpoint();
  for (const change of changes) {
    for (const resource of change.resources) {
      if (change.change === "create") note(sessionId, resource, endpoint);
      else if (change.verb === "rm") forget(sessionId, resource);
    }
  }
}
