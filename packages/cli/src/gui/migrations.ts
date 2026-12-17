/**
 * Startup migrations: sweeps that run until they complete once and then never
 * again (`migrations-journal.ts`: completion marker, plan written before any
 * change, pre-image backups). Each is safe to interrupt: the next boot replays
 * the journal and converges.
 */

import { runLegacyFormatsSweep } from "./migrations-legacy-formats.js";
import { runProviderFlatFieldsSweep } from "./migrations-provider-fields.js";
import type { StartupMigrationOptions } from "./migrations-journal.js";

export type { StartupMigrationOptions };

/**
 * Run the startup migrations that have not completed yet. The provider sweep
 * finishes before this returns its promise; the folder sweep settles with it.
 */
export async function runStartupMigrations(opts: StartupMigrationOptions): Promise<void> {
  runProviderFlatFieldsSweep(opts);
  await runLegacyFormatsSweep(opts);
}
