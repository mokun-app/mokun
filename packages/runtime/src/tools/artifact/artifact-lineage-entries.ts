/**
 * Which lineage covers a chat or library file: an entry carries its own record
 * and one per page folder of a design hand-off, a chat session one per unit.
 * The records themselves are `artifact-lineage.ts`.
 */

import fs from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { chatProjectLibraryRoot, chatSessionRoot } from "../../workspace/chat-session-layout.js";
import { readLineage, type Lineage } from "./artifact-lineage.js";

/**
 * The lineage of a unit that sits in a chat session: a kept record there is
 * the leftover of a keep that was rewound (the unit moved back with it), not a
 * copy record, so it reads as none.
 */
function readSessionUnitLineage(unitRoot: string): Lineage | null {
  const lineage = readLineage(unitRoot);
  return lineage?.kept ? null : lineage;
}

/** A lineage with the copy root it covers (`""`: the whole entry), relative to the entry. */
export interface EntryLineage {
  root: string;
  lineage: Lineage;
}

/**
 * Every lineage a library entry carries: its own (a promotion copies one
 * unit to the entry's root) and one per page folder of a design hand-off
 * (`pages/<folder>/`). Page folders hold the units' own versions.
 */
export function readEntryLineages(entryDir: string): EntryLineage[] {
  const found: EntryLineage[] = [];
  const own = readLineage(entryDir);
  if (own) found.push({ root: "", lineage: own });
  let folders: fs.Dirent[] = [];
  try {
    folders = fs.readdirSync(path.join(entryDir, "pages"), { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      noteSuppressedError("artifact-lineage-entries.pages", error, "probe");
    }
  }
  for (const folder of folders) {
    if (!folder.isDirectory()) continue;
    const lineage = readLineage(path.join(entryDir, "pages", folder.name));
    if (lineage) found.push({ root: `pages/${folder.name}`, lineage });
  }
  return found;
}

/** The lineage of the copied folder a session ref (`artifacts/<folder>/…`) sits in; read once per folder. */
export function sessionLineageReader(sessionRoot: string): (ref: string) => Lineage | null {
  const cache = new Map<string, Lineage | null>();
  return (ref) => {
    const [area, folder, inside] = ref.split("/");
    if (!area || !folder || inside === undefined) return null;
    const unit = `${area}/${folder}`;
    if (!cache.has(unit))
      cache.set(unit, readSessionUnitLineage(path.join(sessionRoot, area, folder)));
    return cache.get(unit) ?? null;
  };
}

/** The lineage of a chat or library file (a resolved ref of `chat-files.ts`); null when it is no copy. */
export function pageLineage(
  file: { projectRoot: string; ref: string; area: "session" | "library" },
  sessionId: string
): Lineage | null {
  if (file.area === "session") {
    return sessionLineageReader(chatSessionRoot(file.projectRoot, sessionId))(file.ref);
  }
  const [, name, ...inside] = file.ref.split("/");
  if (!name) return null;
  const entryDir = path.join(chatProjectLibraryRoot(file.projectRoot), name);
  return lineageCovering(readEntryLineages(entryDir), inside.join("/"), `library/${name}`);
}

/** A page that is a copy: its lineage, the copy's root folder and the page's path inside it. */
export interface PageCopy {
  lineage: Lineage;
  copyRoot: string;
  /** `/`-separated, as the copy's base snapshot (`chat/design-unit-base.ts`) names the page. */
  rel: string;
}

/** The copy a chat or library page sits in; null when it is no copy (a library file outside every copied page folder counts as none). */
export function pageCopy(
  file: { projectRoot: string; ref: string; area: "session" | "library" },
  sessionId: string
): PageCopy | null {
  if (file.area === "session") {
    const [area, folder, ...inside] = file.ref.split("/");
    if (!area || !folder || inside.length === 0) return null;
    const copyRoot = path.join(chatSessionRoot(file.projectRoot, sessionId), area, folder);
    const lineage = readSessionUnitLineage(copyRoot);
    return lineage ? { lineage, copyRoot, rel: inside.join("/") } : null;
  }
  const [, name, ...inside] = file.ref.split("/");
  if (!name) return null;
  const entryDir = path.join(chatProjectLibraryRoot(file.projectRoot), name);
  const rel = inside.join("/");
  const covering = coveringEntry(readEntryLineages(entryDir), rel);
  if (!covering) return null;
  const { root, lineage } = covering;
  return {
    lineage,
    copyRoot: root ? path.join(entryDir, root) : entryDir,
    rel: root ? rel.slice(root.length + 1) : rel
  };
}

/** The lineage that names an entry's source: its own, else the first page folder's. */
export function readEntryLineage(entryDir: string): Lineage | null {
  return readEntryLineages(entryDir)[0]?.lineage ?? null;
}

/**
 * The lineage covering `rel` (a path inside the entry at `entryRef`): the deepest
 * root it sits under. A file outside every covered root (a hand-off's design
 * system) came from the same source as the entry's units, so it gets that
 * source with the entry as target and no base — no unit of the source is its version.
 */
export function lineageCovering(
  lineages: readonly EntryLineage[],
  rel: string,
  entryRef: string
): Lineage | null {
  const best = coveringEntry(lineages, rel);
  if (best) return best.lineage;
  const first = lineages[0]?.lineage;
  return first
    ? { source: first.source, target: { ...first.target, ref: entryRef }, at: first.at }
    : null;
}

/** The deepest copy root a path inside an entry sits under; null outside every covered root. */
function coveringEntry(lineages: readonly EntryLineage[], rel: string): EntryLineage | null {
  let best: EntryLineage | null = null;
  for (const entry of lineages) {
    const covers = entry.root === "" || rel === entry.root || rel.startsWith(`${entry.root}/`);
    if (covers && (!best || entry.root.length > best.root.length)) best = entry;
  }
  return best;
}

/** The folder whose record makes a chat or library file a copy (where a disconnect cuts); null when it is no copy. */
export function pageLineageRoot(
  file: { projectRoot: string; ref: string; area: "session" | "library" },
  sessionId: string
): string | null {
  if (file.area === "session") {
    const [area, folder, inside] = file.ref.split("/");
    if (!area || !folder || inside === undefined) return null;
    const root = path.join(chatSessionRoot(file.projectRoot, sessionId), area, folder);
    return readSessionUnitLineage(root) ? root : null;
  }
  const [, name, ...inside] = file.ref.split("/");
  if (!name) return null;
  const entryDir = path.join(chatProjectLibraryRoot(file.projectRoot), name);
  const lineages = readEntryLineages(entryDir);
  const covering = coveringEntry(lineages, inside.join("/")) ?? lineages[0];
  return covering ? path.join(entryDir, covering.root) : null;
}
