import { ensureSessionDb, getSessionRow } from "./session-db.js";
import { isValidSessionId } from "../workspace/session-id.js";
import { updateSessionRecord } from "./session-store.js";
import {
  applySessionOpened,
  applySessionRunOrigin,
  readSessionRunOriginValue,
  type SessionRunOrigin
} from "./session-run-origin.js";

/** Mark a stored chat as an agent run. False when the chat is not stored yet or the origin is malformed. */
export function setSessionOrigin(id: string, origin: SessionRunOrigin): boolean {
  let found = false;
  let changed = false;
  const written = updateSessionRecord(id, (data) => {
    found = true;
    changed = applySessionRunOrigin(data, origin);
    return changed;
  });
  return found && (written || (!changed && readSessionRunOriginValue(origin) !== undefined));
}

/** Mark a stored chat as started by `mokun exec`. False when the chat is not stored yet. */
export function setSessionHeadless(id: string): boolean {
  let marked = false;
  const written = updateSessionRecord(id, (data) => {
    marked = data.headless === true;
    data.headless = true;
    return !marked;
  });
  return written || marked;
}

/** Stamp `openedAt` the first time a run or headless chat is focused. True when this call stamped it. */
export function markSessionOpened(id: string, now: Date = new Date()): boolean {
  if (!isValidSessionId(id)) return false;
  const row = getSessionRow(ensureSessionDb(), id);
  // Row-only precheck: focusing an ordinary chat must not load its transcript.
  if (!row || (row.originJson === null && !row.headless) || row.openedAt !== null) return false;
  return updateSessionRecord(id, (data) => applySessionOpened(data, now));
}
