/**
 * Boot sweep `legacy-formats-v1`: the one conversion of old stored shapes
 * before their readers go. It visits the folders Mokun knows (chat projects,
 * the shared chat space, the root of every stored session):
 *
 * - plans (`.mokun/workplan.json`, `.mokun/sessions/<id>/workplan.json`) stored
 *   under an older storage envelope are rewritten under the current one;
 * - the visible `<file>.spec.json` next to a docx / pptx / xlsx moves to
 *   `.mokun/specs/` (`moveLegacyOfficeSidecar`).
 *
 * Every file it will touch is copied under `migration-backups/` first; one
 * that cannot be read stays where it is and is listed in the journal. A folder
 * Mokun has never opened is not visited, so its files keep their readers.
 *
 * REMOVABLE-COMPAT legacy-formats-v1 (delete with this sweep, together):
 * `migrateWorkplanInner` / `migrateWorkplanPayload` (`workplan/store.ts`) and
 * their use in `backup-restore.ts`, `workplanEnvelopeIsOlder` and
 * `upgradeWorkplanFile`, and the `<file>.spec.json` reader and retire step of
 * `office-sidecar.ts` with `moveLegacyOfficeSidecar`.
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import {
  findWorkspaceFiles,
  moveLegacyOfficeSidecar,
  noteSuppressedError,
  upgradeWorkplanFile,
  workplanEnvelopeIsOlder
} from "@mokun/runtime";

import { chatWorkspaceDir, readChatProjectIndex } from "./chat-project-index.js";
import {
  backupFileOnce,
  readMigrationJournal,
  runJournaled,
  type StartupMigrationOptions
} from "./migrations-journal.js";

export const LEGACY_FORMATS_MIGRATION_ID = "legacy-formats-v1";

const OFFICE_SIDECAR = /\.(?:docx|pptx|xlsx)\.spec\.json$/i;

function knownRoots(opts: StartupMigrationOptions): string[] {
  const roots = [
    chatWorkspaceDir(opts.configDir),
    ...readChatProjectIndex(opts.configDir).projects.map((project) => project.rootPath),
    ...(opts.sessionRoots ?? [])
  ];
  return [...new Set(roots)].filter((root) => root && existsSync(root));
}

function workplanFilesIn(root: string): string[] {
  const state = path.join(root, ".mokun");
  const perSession = (() => {
    try {
      return readdirSync(path.join(state, "sessions")).map((id) =>
        path.join(state, "sessions", id, "workplan.json")
      );
    } catch (error) {
      noteSuppressedError("migrations.workplanFilesIn", error, "probe");
      return [];
    }
  })();
  return [path.join(state, "workplan.json"), ...perSession].filter((file) => existsSync(file));
}

async function officeSidecarsIn(root: string): Promise<string[]> {
  const found = await findWorkspaceFiles({
    workspaceRoot: root,
    limit: Number.POSITIVE_INFINITY,
    filePattern: OFFICE_SIDECAR
  });
  return found.map((rel) => path.join(root, rel));
}

function backupName(file: string): string {
  const label = createHash("sha256").update(file).digest("hex").slice(0, 12);
  return `${label}-${path.basename(file)}`;
}

/** Convert the old stored shapes of every known folder once; a file that cannot be read is listed in the journal. */
export async function runLegacyFormatsSweep(opts: StartupMigrationOptions): Promise<void> {
  if (readMigrationJournal(opts.configDir).completed.includes(LEGACY_FORMATS_MIGRATION_ID)) return;
  try {
    const roots = knownRoots(opts);
    const plans = [...new Set(roots.flatMap(workplanFilesIn))].filter(workplanEnvelopeIsOlder);
    const sidecars = [...new Set((await Promise.all(roots.map(officeSidecarsIn))).flat())];
    const skipped: string[] = [];
    const backup = (file: string) =>
      backupFileOnce(opts.configDir, LEGACY_FORMATS_MIGRATION_ID, backupName(file), file);
    runJournaled(opts, LEGACY_FORMATS_MIGRATION_ID, [...plans, ...sidecars], () => {
      for (const file of plans) {
        backup(file);
        if (upgradeWorkplanFile(file) === "unreadable") skipped.push(file);
      }
      for (const file of sidecars) {
        backup(file);
        if (moveLegacyOfficeSidecar(file.slice(0, -".spec.json".length)) === "unreadable") {
          skipped.push(file);
        }
      }
      return skipped;
    });
  } catch (error) {
    console.error(
      `[migrations] ${LEGACY_FORMATS_MIGRATION_ID} incomplete (retried next boot):`,
      error
    );
  }
}
