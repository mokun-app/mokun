/**
 * The app-wide default design system: which records follow it and how a change
 * of it reaches them.
 */

import fs from "node:fs";
import path from "node:path";

import { readChatProjectIndex, saveChatProject } from "../chat/chat-project-index.js";
import type { ProjectRecord } from "../chat/chat-project-types.js";
import { readDesignFolders } from "../chat/design-folder-index.js";
import { PROJECT_DESIGN_SYSTEM_FILE } from "../design/design-pack.js";
import { designSystemLibraryDir, readDesignCatalog } from "../design/design-system-library.js";
import { loadGlobalProviderSettings } from "../settings/global-provider-settings.js";
import { normalizeDesignProjectFact } from "../tools/artifact/design-project.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  designSystemProblem,
  writeDesignSystemChoice,
  type DesignSystemRefs
} from "./design-system-choice.js";

/**
 * The app default as one lookup: the system id a design may take, the one a
 * chat project may take (only while `designEverywhere` is on), and the design
 * folders that hold a system of their own (a design in one inherits instead).
 * An id that no longer names a pack or library system counts as no default.
 */
export interface AppDefault {
  design: string | null;
  chat: string | null;
  systemFolders: ReadonlySet<string>;
}

export function appDefault(configDir: string): AppDefault {
  const settings = loadGlobalProviderSettings(configDir);
  const id = settings.defaultDesignSystem?.trim() ?? "";
  const problem = id ? designSystemProblem(configDir, id) : null;
  if (problem)
    noteSuppressedError("design-default-system.app-default", new Error(problem), "probe");
  const usable = id && !problem ? id : null;
  return {
    design: usable,
    chat: settings.designEverywhere === true ? usable : null,
    systemFolders: new Set(
      readDesignFolders(configDir).flatMap((folder) =>
        folder.designSystem || folder.importedDesignSystem ? [folder.id] : []
      )
    )
  };
}

/** The refs `id` leaves on a record that holds it: the pack id, or the library system's title. */
function refsOfSystem(configDir: string, id: string): DesignSystemRefs {
  const system = readDesignCatalog(designSystemLibraryDir(configDir)).designSystems.find(
    (candidate) => candidate.id === id
  );
  if (!system) return {};
  return system.imported ? { importedDesignSystem: system.title } : { designSystem: id };
}

function refsOfRecord(record: ProjectRecord): DesignSystemRefs {
  const holder = normalizeDesignProjectFact(record.design) ?? record;
  return {
    ...(holder.designSystem ? { designSystem: holder.designSystem } : {}),
    ...(holder.importedDesignSystem ? { importedDesignSystem: holder.importedDesignSystem } : {})
  };
}

/** A system sits in the root: named by the record, or a `DESIGN.md` nobody chose. */
function holdsSystem(record: ProjectRecord): boolean {
  const refs = refsOfRecord(record);
  return (
    Boolean(refs.designSystem || refs.importedDesignSystem) ||
    fs
      .statSync(path.join(record.rootPath, PROJECT_DESIGN_SYSTEM_FILE), { throwIfNoEntry: false })
      ?.isFile() === true
  );
}

/**
 * The default's id for `record`, or null when the record takes none: a design
 * with its own system or its folder's (or one that builds a system), a chat
 * project the user cleared, and any record that holds a system nobody copied
 * from the default.
 */
function defaultFor(record: ProjectRecord, available: AppDefault): string | null {
  const fact = normalizeDesignProjectFact(record.design);
  const id = fact ? available.design : available.chat;
  if (!id || record.followsDefaultDesignSystem === false) return null;
  if (fact && (fact.ownDesignSystem === true || fact.outputType === "design_system")) return null;
  if (fact?.folderId && available.systemFolders.has(fact.folderId)) return null;
  return record.followsDefaultDesignSystem === true || !holdsSystem(record) ? id : null;
}

/** `record` with the default `id` written into its root, named where the record names its system. Unchanged when nothing could be written. */
export function withFollowedDefault(
  configDir: string,
  record: ProjectRecord,
  id: string
): ProjectRecord {
  const refs = writeDesignSystemChoice(configDir, record.rootPath, id, { overwrite: true });
  if (!refs.designSystem && !refs.importedDesignSystem) return record;
  const { designSystem: _pack, importedDesignSystem: _library, ...plain } = record;
  const fact = normalizeDesignProjectFact(record.design);
  if (!fact) return { ...plain, ...refs, followsDefaultDesignSystem: true };
  const { designSystem: _factPack, importedDesignSystem: _factLibrary, ...rest } = fact;
  return { ...plain, design: { ...rest, ...refs }, followsDefaultDesignSystem: true };
}

/**
 * `record` on the app default when it takes it (`defaultFor`) and does not
 * hold it yet; the same record otherwise. Applied to a new design or chat
 * project and, by `reapplyAppDefault`, to every existing one.
 */
export function withAppDefaultSystem(
  configDir: string,
  record: ProjectRecord,
  available: AppDefault = appDefault(configDir)
): ProjectRecord {
  const id = defaultFor(record, available);
  if (!id) return record;
  const wanted = refsOfSystem(configDir, id);
  const held = refsOfRecord(record);
  if (
    record.followsDefaultDesignSystem === true &&
    wanted.designSystem === held.designSystem &&
    wanted.importedDesignSystem === held.importedDesignSystem
  ) {
    return record;
  }
  return withFollowedDefault(configDir, record, id);
}

/**
 * The app default (or `designEverywhere`) changed: every design and chat
 * project that follows it takes the new system, the ones that hold a system of
 * their own stay as they are. Only records that change are written. Returns
 * their ids, whose project context must refresh.
 */
export function reapplyAppDefault(configDir: string): string[] {
  const available = appDefault(configDir);
  if (!available.design) return [];
  const changed: string[] = [];
  for (const record of readChatProjectIndex(configDir).projects) {
    const next = withAppDefaultSystem(configDir, record, available);
    if (next === record) continue;
    saveChatProject(configDir, next);
    changed.push(record.id);
  }
  return changed;
}
