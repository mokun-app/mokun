/**
 * What ends when this runtime stops, by name: the chats that work or wait for the user, the
 * commands and terminals beside them, the downloads. An app asks before it quits over any of it.
 */

import { anySessionBusy } from "../agent/session/session-activity.js";
import { runningBesideChats } from "../tools/shell/shell-task-registry.js";
import { redactSecretText } from "../utils/redaction.js";
import { truncate } from "../utils/text-utils.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";
import { liveSessionActivity } from "./state-snapshot.js";

export interface RunningWorkRow {
  kind: "chat" | "command" | "terminal" | "download";
  /** One line; empty for a chat without a title. */
  name: string;
}

/** Graphemes of a name: one line of a quit dialog. @provenance design */
const MAX_NAME_LENGTH = 60;

function oneLine(name: string): string {
  return truncate(redactSecretText(name).replace(/\s+/gu, " ").trim(), MAX_NAME_LENGTH, "…");
}

function busyChats(deps: IpcServerDeps): RunningWorkRow[] {
  const busy = Object.entries(liveSessionActivity(deps)).filter(([id, row]) =>
    anySessionBusy({ [id]: row })
  );
  if (busy.length === 0) return [];
  const titles = new Map((deps.listSessions?.() ?? []).map(({ id, title }) => [id, title]));
  return busy.map(([id]) => ({ kind: "chat", name: oneLine(titles.get(id) ?? "") }));
}

export function runningWork(deps: IpcServerDeps): RunningWorkRow[] {
  const downloads = (deps.localLibrary?.status()?.downloads ?? []).filter(
    ({ phase }) => phase === "running"
  );
  return [
    ...busyChats(deps),
    ...runningBesideChats().map(({ kind, name }) => ({ kind, name: oneLine(name) })),
    ...downloads.map(({ name }) => ({ kind: "download" as const, name: oneLine(name) }))
  ];
}
