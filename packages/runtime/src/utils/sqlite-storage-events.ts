/**
 * What happened to a database at open that the user must hear about, queued
 * until a chat drains it.
 */

/** What happened to a database at open that the user must hear about (`surfaceStorageEvents`). */
export type StorageEvent =
  | { kind: "database_set_aside"; database: string; movedTo: string; recovered: boolean }
  | { kind: "database_newer"; database: string; found: number; supported: number }
  | { kind: "database_migration_failed"; database: string; error: string; backup?: string };

/** Events kept until a chat drains them; a database that fails every open must not grow this. @provenance cap */
const MAX_PENDING_EVENTS = 20;
const pendingEvents: StorageEvent[] = [];
const announced = new Set<string>();

/** Queue `event` once per kind and file; transient handles reopen the same file many times. */
export function recordStorageEvent(event: StorageEvent, file: string): void {
  const key = `${event.kind}:${file}`;
  if (announced.has(key) || pendingEvents.length >= MAX_PENDING_EVENTS) return;
  announced.add(key);
  pendingEvents.push(event);
}

/** Hand the queued events to the chat that tells the user; each is returned once. */
export function drainStorageEvents(): StorageEvent[] {
  return pendingEvents.splice(0);
}
