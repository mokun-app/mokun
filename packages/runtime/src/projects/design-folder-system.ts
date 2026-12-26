import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import {
  PROJECT_DESIGN_SYSTEM_DIR,
  PROJECT_DESIGN_SYSTEM_FILE,
  designFactProblem,
  readDesignPackCatalog
} from "../design/design-pack.js";
import {
  applyLibraryDesignSystem,
  designSystemLibraryDir,
  readDesignCatalog
} from "../design/design-system-library.js";
import { copyDesignSystem } from "../design/design-system-write.js";
import { loadCodeDesignSystem } from "../design/project-design-system.js";
import { loadGlobalProviderSettings } from "../settings/global-provider-settings.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  normalizeDesignProjectFact,
  type DesignProjectFact
} from "../tools/artifact/design-project.js";
import { seedDesignFromTemplate } from "./design-chat-seed.js";
import { writeProjectDesignSystem } from "../design/design-pack-system-write.js";

import { readChatProjectIndex, saveChatProject } from "../chat/chat-project-index.js";
import type { DesignFolderRecord, ProjectRecord } from "../chat/chat-project-types.js";
import {
  findDesignFolder,
  readDesignFolders,
  saveDesignFolder
} from "../chat/design-folder-index.js";

/**
 * The one owner of "which design system a design has". A pack or library
 * system is written into a root by `writeDesignSystemChoice`; a design folder
 * passes it on to its member designs by copying its own root's files, so every
 * reader of a project's `DESIGN.md` keeps reading the project root. A member
 * inherits unless the user chose a system for that design
 * (`design.ownDesignSystem`).
 *
 * Which system a design or chat project holds, most specific first: the
 * repository's own (code surface, `loadCodeDesignSystem` — never touched
 * here, a repo has its own look, so the app default is not put into code
 * mode), the project's own pick, its design folder's system, the app default
 * (`defaultDesignSystem`), none. The app default is copied like any other
 * system and marked `followsDefaultDesignSystem`, so a later change of the
 * default replaces it in exactly the records that still follow it.
 */

export interface DesignSystemRefs {
  /** Pack system id. */
  designSystem?: string;
  /** Title of a library system (copied, so removing it later changes nothing). */
  importedDesignSystem?: string;
}

/**
 * Write the chosen system into `rootPath`: a pack system stays named by its
 * id; a library system becomes the root's own copy and is named by its title.
 * An id that is neither writes nothing and names nothing.
 */
export function writeDesignSystemChoice(
  configDir: string,
  rootPath: string,
  id: string,
  options: { overwrite: boolean }
): DesignSystemRefs {
  // A new root is created on save, after its system is settled here.
  fs.mkdirSync(rootPath, { recursive: true });
  if (readDesignPackCatalog().designSystems.some((system) => system.id === id)) {
    writeProjectDesignSystem(rootPath, id, options);
    return { designSystem: id };
  }
  const title = applyLibraryDesignSystem(designSystemLibraryDir(configDir), id, rootPath);
  return title ? { importedDesignSystem: title } : {};
}

/** `fact` with its system written into `rootPath` and named the way the fact names systems. */
export function applyDesignSystemChoice(
  configDir: string,
  rootPath: string,
  fact: DesignProjectFact,
  options: { overwrite: boolean }
): DesignProjectFact {
  const id = fact.designSystem;
  if (!id) return fact;
  const { designSystem: _id, importedDesignSystem: _title, ...rest } = fact;
  return { ...rest, ...writeDesignSystemChoice(configDir, rootPath, id, options) };
}

/** What a folder passes on: the system it names, if any. */
export function folderSystemRefs(folder: DesignFolderRecord): DesignSystemRefs {
  return {
    ...(folder.designSystem ? { designSystem: folder.designSystem } : {}),
    ...(folder.importedDesignSystem ? { importedDesignSystem: folder.importedDesignSystem } : {})
  };
}

/** The reason a design-system id cannot be chosen (pack or library), if any. */
export function designSystemProblem(configDir: string, id: string): string | null {
  return designFactProblem(
    { outputType: "auto", designSystem: id },
    readDesignCatalog(designSystemLibraryDir(configDir))
  );
}

/**
 * Make `id` (or, for `null`, nothing) the system of a root's holder — a design
 * folder or a plain chat project; the root's files follow. `null` removes the
 * `DESIGN.md` and `design-system/` the root holds.
 */
export function withRootSystem<T extends DesignSystemRefs & { rootPath: string }>(
  configDir: string,
  holder: T,
  id: string | null
): T {
  const { designSystem: _pack, importedDesignSystem: _library, ...rest } = holder;
  if (id === null) {
    fs.rmSync(path.join(holder.rootPath, PROJECT_DESIGN_SYSTEM_FILE), { force: true });
    fs.rmSync(path.join(holder.rootPath, PROJECT_DESIGN_SYSTEM_DIR), {
      recursive: true,
      force: true
    });
    return rest as T;
  }
  return {
    ...rest,
    ...writeDesignSystemChoice(configDir, holder.rootPath, id, { overwrite: true })
  } as T;
}

/**
 * A plain chat project (no `design` fact) takes `id` as its system, or none
 * for `null`; a design's system stays in its fact. Choosing replaces whatever
 * `DESIGN.md` the root holds, a hand-written one included — it is the user's
 * explicit pick. Clearing acts only on a system a choice wrote: a `DESIGN.md`
 * nobody chose is the user's own file. Throws on an id that is in neither the
 * pack nor the library, and on a design project.
 */
export function withProjectSystem(
  configDir: string,
  record: ProjectRecord,
  id: string | null
): ProjectRecord {
  if (normalizeDesignProjectFact(record.design)) {
    throw new Error("a design's system is chosen through its design fact");
  }
  if (id === null) {
    // "None" is the user's word: the app default does not fill the project again.
    const cleared =
      record.designSystem || record.importedDesignSystem
        ? withRootSystem(configDir, record, null)
        : record;
    return { ...cleared, followsDefaultDesignSystem: false };
  }
  const problem = designSystemProblem(configDir, id);
  if (problem) throw new Error(problem);
  if (id === record.designSystem) return withoutFollow(record);
  const next = withRootSystem(configDir, record, id);
  if (!next.designSystem && !next.importedDesignSystem) {
    throw new Error(`unknown design system: ${id}`);
  }
  return withoutFollow(next);
}

/**
 * `record` (a member design) with the folder's system copied into its root and
 * its fact naming it; unchanged when the folder has no system to give.
 */
export function withInheritedSystem(
  folder: DesignFolderRecord,
  record: ProjectRecord
): ProjectRecord {
  const fact = normalizeDesignProjectFact(record.design);
  const refs = folderSystemRefs(folder);
  if (!fact || (!refs.designSystem && !refs.importedDesignSystem)) return record;
  if (!copyDesignSystem(folder.rootPath, record.rootPath)) return record;
  const { designSystem: _pack, importedDesignSystem: _library, ...rest } = fact;
  return { ...withoutFollow(record), design: { ...rest, ...refs } };
}

/** Designs of `folderId` that follow the folder's system. */
export function inheritingMembers(configDir: string, folderId: string): ProjectRecord[] {
  return readChatProjectIndex(configDir).projects.filter((project) => {
    const fact = normalizeDesignProjectFact(project.design);
    return fact?.folderId === folderId && fact.ownDesignSystem !== true;
  });
}

/**
 * The folder's system changed: every inheriting member gets the new files.
 * Returns the ids of the designs whose project context must refresh.
 */
export function reapplyFolderSystem(configDir: string, folder: DesignFolderRecord): string[] {
  const changed: string[] = [];
  for (const member of inheritingMembers(configDir, folder.id)) {
    const next = withInheritedSystem(folder, member);
    if (next === member) continue;
    saveChatProject(configDir, next);
    changed.push(member.id);
  }
  return changed;
}

/** Persist a folder whose system changed and pass the change on to its members. */
export function saveFolderWithSystem(
  configDir: string,
  folder: DesignFolderRecord,
  id: string | null
): { folder: DesignFolderRecord; changedDesignIds: string[] } {
  const next = withRootSystem(configDir, folder, id);
  saveDesignFolder(configDir, next);
  return { folder: next, changedDesignIds: reapplyFolderSystem(configDir, next) };
}

/** `record` without the claim that its system is the app default's. */
function withoutFollow(record: ProjectRecord): ProjectRecord {
  const { followsDefaultDesignSystem: _claim, ...rest } = record;
  return rest;
}

/**
 * Copy a code workspace's design system (`loadCodeDesignSystem`: root
 * `DESIGN.md` with `design-system/` beside it, else the newest hand-off) into
 * `rootPath`. The workspace is only read. False when it has none.
 */
export function copyRepoSystem(workspaceRoot: string, rootPath: string): boolean {
  const system = loadCodeDesignSystem(workspaceRoot);
  if (!system) return false;
  const systemRoot = path.join(workspaceRoot, ...system.codeDir!.split("/").filter(Boolean));
  return copyDesignSystem(systemRoot, rootPath);
}

/**
 * `record` (a design) holding the workspace's system as its own: copied into
 * its root, named by `title`, marked own — a folder it later joins never
 * replaces it — and tied to the workspace (`repoSystem`) so the sync can
 * keep it current. `record` unchanged when the workspace has no system.
 */
export function withRepoSystem(
  record: ProjectRecord,
  fact: DesignProjectFact,
  repo: { path: string; title: string }
): ProjectRecord {
  if (!copyRepoSystem(repo.path, record.rootPath)) return record;
  const { followsDefaultDesignSystem: _replaced, ...own } = withoutFollow(record);
  return {
    ...own,
    design: {
      ...fact,
      importedDesignSystem: repo.title,
      ownDesignSystem: true,
      repoSystem: repo.path
    }
  };
}

/**
 * The workspace whose system `record` still holds as its own, or null: the
 * design never picked another system since (a pick, or "use the folder's
 * again", drops the tie), and the workspace is still attached read-only.
 */
export function ownedRepoSystem(record: ProjectRecord): string | null {
  const fact = normalizeDesignProjectFact(record.design);
  const repo = fact?.repoSystem;
  if (!fact || !repo || fact.ownDesignSystem !== true || fact.designSystem) return null;
  const attached = record.readOnlyPaths.some((entry) => {
    const item = entry as { path?: unknown; enabled?: unknown } | null;
    return (
      item?.enabled !== false && typeof item?.path === "string" && path.resolve(item.path) === repo
    );
  });
  return attached ? repo : null;
}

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
  if (problem) noteSuppressedError("design-folder-system.app-default", new Error(problem), "probe");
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
function withFollowedDefault(configDir: string, record: ProjectRecord, id: string): ProjectRecord {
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

/** The fact as stored: `ownDesignSystem` is kept only when it is `true`. */
function storedFact(fact: DesignProjectFact, own: boolean | undefined): DesignProjectFact {
  const { ownDesignSystem: _claim, ...rest } = fact;
  return own === true ? { ...rest, ownDesignSystem: true } : rest;
}

/**
 * `record` whose first chat starts on the pack template the fact names: the
 * template's example is that chat's page, so the model edits it instead of
 * retyping it, linked to the record's design system as it stands. Unchanged
 * when the pack, the template or its example is missing.
 */
function withTemplateSeed(record: ProjectRecord, fact: DesignProjectFact): ProjectRecord {
  if (!fact.template) return record;
  const seedSessionId = randomUUID();
  const seed = seedDesignFromTemplate({
    templateId: fact.template,
    designRoot: record.rootPath,
    designSessionId: seedSessionId,
    systemRoot: record.rootPath
  });
  return seed ? { ...record, seedSessionId } : record;
}

/**
 * A new design: its own system (a pick) is written and marked own; inside a
 * folder with one, it starts with the folder's system, else with the app
 * default; a template becomes the first chat's page. Throws on a folder that does not exist, before
 * anything is written.
 */
export function withNewDesign(
  configDir: string,
  record: ProjectRecord,
  accepted: DesignProjectFact
): ProjectRecord {
  const folder = accepted.folderId ? findDesignFolder(configDir, accepted.folderId) : undefined;
  if (accepted.folderId && !folder) throw new Error(`unknown design folder: ${accepted.folderId}`);
  const applied = applyDesignSystemChoice(configDir, record.rootPath, accepted, {
    overwrite: false
  });
  const own = Boolean(accepted.designSystem) || accepted.ownDesignSystem === true;
  const designed = { ...record, design: storedFact(applied, own) };
  // The seed links the final system, so the folder's, then the app default, come before it.
  const inherited = folder && !own ? withInheritedSystem(folder, designed) : designed;
  return withTemplateSeed(withAppDefaultSystem(configDir, inherited), applied);
}

/**
 * An edited fact on an existing design. Choosing another system is the
 * user's explicit "use this one" (marked own); `ownDesignSystem: false` says
 * "use the folder's system again" and copies it in, or the app default's when
 * the folder has none. The folder is never
 * changed by an edit — only a move changes it.
 */
export function withUpdatedDesign(
  configDir: string,
  existing: ProjectRecord,
  accepted: DesignProjectFact | null | undefined
): ProjectRecord {
  if (accepted === undefined) return existing;
  if (accepted === null) return { ...existing, design: null };
  const current = normalizeDesignProjectFact(existing.design);
  const picked = Boolean(accepted.designSystem) && accepted.designSystem !== current?.designSystem;
  const applied = picked
    ? applyDesignSystemChoice(configDir, existing.rootPath, accepted, { overwrite: true })
    : accepted;
  // A fact without a system keeps the design's imported one (its DESIGN.md is still there).
  const kept =
    !applied.designSystem && !applied.importedDesignSystem && current?.importedDesignSystem
      ? { ...applied, importedDesignSystem: current.importedDesignSystem }
      : applied;
  const { folderId: _claim, origin: _originClaim, repoSystem: _repoClaim, ...fact } = kept;
  const own = picked ? true : (fact.ownDesignSystem ?? current?.ownDesignSystem);
  // The tie to a workspace's system survives only while the design keeps that system.
  const keepsRepo =
    current?.repoSystem !== undefined &&
    own === true &&
    !picked &&
    fact.importedDesignSystem === current.importedDesignSystem;
  const record: ProjectRecord = {
    ...(own === true ? withoutFollow(existing) : existing),
    design: {
      ...storedFact(fact, own),
      ...(current?.folderId ? { folderId: current.folderId } : {}),
      ...(current?.origin ? { origin: current.origin } : {}),
      ...(keepsRepo && current?.repoSystem ? { repoSystem: current.repoSystem } : {})
    }
  };
  if (accepted.ownDesignSystem !== false) return record;
  const folder = current?.folderId ? findDesignFolder(configDir, current.folderId) : undefined;
  if (folder?.designSystem || folder?.importedDesignSystem) {
    return withInheritedSystem(folder, record);
  }
  const id = appDefault(configDir).design;
  return id && fact.outputType !== "design_system"
    ? withFollowedDefault(configDir, record, id)
    : record;
}
