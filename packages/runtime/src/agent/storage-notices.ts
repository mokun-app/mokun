import { drainStorageEvents } from "../utils/sqlite-storage-events.js";
import type { AgentStore } from "./store/agent-store.js";

/**
 * Tell the user, in this chat, what happened to a database file when it was
 * opened (set aside, newer than this build, migration failed). The events are
 * queued by `openGuardedSqlite` / `backupBeforeMigration` before any chat
 * exists, so the first scope created afterwards drains them.
 */
export function surfaceStorageEvents(store: Pick<AgentStore, "applyNotice">): void {
  for (const event of drainStorageEvents()) {
    switch (event.kind) {
      case "database_set_aside":
        store.applyNotice("database_set_aside", {
          database: event.database,
          movedTo: event.movedTo,
          recovered: event.recovered
        });
        break;
      case "database_newer":
        store.applyNotice("database_newer", {
          database: event.database,
          found: event.found,
          supported: event.supported
        });
        break;
      case "database_migration_failed":
        store.applyNotice("database_migration_failed", {
          database: event.database,
          error: event.error,
          ...(event.backup ? { backup: event.backup } : {})
        });
        break;
    }
  }
}
