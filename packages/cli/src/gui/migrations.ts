/**
 * Startup migrations: sweeps that run until they complete once and then never
 * again (`migrations-journal.ts`: completion marker, plan written before any
 * change, pre-image backups). Each is safe to interrupt: the next boot replays
 * the journal and converges.
 */

import { runProviderFlatFieldsSweep } from "./migrations-provider-fields.js";
import type { StartupMigrationOptions } from "./migrations-journal.js";

export type { StartupMigrationOptions };

/** Run the startup migrations that have not completed yet. */
export function runStartupMigrations(opts: StartupMigrationOptions): void {
  runProviderFlatFieldsSweep(opts);
}
