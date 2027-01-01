/** What the runtimes say a quit would end (`/api/activity` `running`), as Swift `RunningWork`. */

import { isRecord } from "./is-record.js";

const KINDS = ["chat", "command", "terminal", "download"] as const;

export interface RunningWork {
  kind: (typeof KINDS)[number];
  /** Empty for a chat without a title. */
  name: string;
}

/** A row of a kind this app does not know is left out. */
export function readRunningWork(raw: unknown): RunningWork[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row): RunningWork[] => {
    if (!isRecord(row) || typeof row.name !== "string") return [];
    const kind = KINDS.find((known) => known === row.kind);
    return kind ? [{ kind, name: row.name }] : [];
  });
}
