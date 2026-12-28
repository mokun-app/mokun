/**
 * Which switches a project decides itself, from the `switches` of a `listSkills` / `listMcpServers`
 * answer (runtime `contracts/switch-wire.ts`); every other one follows the app.
 */

import { isRecord } from "./is-record.js";

const NONE: ReadonlySet<string> = new Set();

/** The keys with `origin: "project"`; null when the runtime sends no switches. */
export function readOwnSwitchKeys(result: unknown): ReadonlySet<string> | null {
  const switches = isRecord(result) && isRecord(result.switches) ? result.switches : null;
  if (!switches) return null;
  const own = Object.keys(switches).filter((key) => {
    const entry = switches[key];
    return isRecord(entry) && entry.origin === "project";
  });
  return own.length > 0 ? new Set(own) : NONE;
}

/** Whether the project switched off an entry of the app's list (`projectEnabled: false`). */
export function hasOwnListing(rows: unknown): boolean {
  return Array.isArray(rows) && rows.some((row) => isRecord(row) && row.projectEnabled === false);
}
