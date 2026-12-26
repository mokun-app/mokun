import path from "node:path";

import { folderVersion, unitStamp, unitVersion, type UnitStamp } from "./design-unit-copy.js";
import { loadCopiesIndex, type CopiesIndex } from "./artifact-copies-index.js";
import {
  readLineage,
  type Lineage,
  type LineageTarget
} from "../tools/artifact/artifact-lineage.js";
import { type EntryLineage } from "../tools/artifact/artifact-lineage-entries.js";
import { chatSessionRoot } from "../workspace/chat-session-layout.js";
import { isValidSessionId } from "../workspace/session-id.js";

/**
 * What a listing can say about a copy's link to its source, in data only
 * (clients word it): the source changed after the copy was taken, the source
 * is gone, or copies of a source page changed since they were taken. Never
 * live — it is a comparison of recorded versions with the files as they are
 * now, bounded per listing and cached by a stat stamp so an unchanged unit is
 * never hashed twice.
 */
export interface LineageFacts {
  /** This copy's source has changed since the copy's `base`. */
  sourceNewer?: { modifiedAt: number };
  /** This copy's source no longer exists. */
  sourceGone?: true;
  /** Copies of this page whose files changed since they were taken. */
  copiesNewer?: Array<{ target: LineageTarget; modifiedAt: number }>;
}

/**
 * Units whose files one listing stat-walks; past it the rest report no fact (unknown, never wrong).
 * @provenance cap
 */
const MAX_UNIT_CHECKS_PER_LISTING = 64;

/**
 * Copies of one source page a listing reports.
 * @provenance cap
 */
const MAX_COPIES_PER_PAGE = 8;

/**
 * Units whose hash is remembered between listings (a unit is a few files; the memory is a few KB each).
 * @provenance cap
 */
const MAX_CACHED_UNITS = 512;

interface CachedVersion {
  stamp: UnitStamp;
  hash: string;
}

const versionCache = new Map<string, CachedVersion>();

const sameStamp = (a: UnitStamp, b: UnitStamp): boolean =>
  a.modifiedAt === b.modifiedAt && a.files === b.files && a.bytes === b.bytes;

/** The current hash of a unit (`unit` "" = a copy's folder); the stat stamp decides whether the cached hash still holds. */
function currentHash(root: string, unit: string, stamp: UnitStamp): string {
  const key = `${root}\0${unit}`;
  const cached = versionCache.get(key);
  if (cached && sameStamp(cached.stamp, stamp)) return cached.hash;
  const hash = (unit ? unitVersion(root, unit) : folderVersion(root)).hash;
  if (versionCache.size >= MAX_CACHED_UNITS) versionCache.clear();
  versionCache.set(key, { stamp, hash });
  return hash;
}

/** Where a decorated file sits: its project (a chat source of the same project is found without the index) and, for a session file, the chat. */
export interface FactsFile {
  projectRoot: string;
  /** Session files: the chat's root and the file's ref and unit (`promotionUnit`). */
  sessionRoot?: string;
  ref?: string;
  unit?: string | null;
  /** Library files: the entry's folder and the lineages it carries. */
  entryDir?: string;
  lineages?: readonly EntryLineage[];
}

/**
 * Where a copy's source unit is read from: the copies index record of the copy,
 * else (a chat source of the same project, before the index existed) the
 * lineage's own session and ref. Null when neither names a source.
 */
export function copySource(
  index: CopiesIndex,
  copyRoot: string,
  lineage: Lineage,
  projectRoot: string
): { root: string; unit: string } | null {
  const record = index.ofCopy(path.resolve(copyRoot));
  if (record) return { root: record.sourceRoot, unit: record.unit };
  const { sessionId, ref } = lineage.source;
  if (!ref || !isValidSessionId(sessionId)) return null;
  // A page ref names its folder unit; a unit ref is its own.
  const [area, folder] = ref.split("/");
  return {
    root: chatSessionRoot(projectRoot, sessionId),
    unit: area && folder ? `${area}/${folder}` : ref
  };
}

/** A copy in code records no folder of its own (`writeLineage`): it is the part of the copy's root before its ref. */
function copyTarget(copyRoot: string, target: LineageTarget): LineageTarget {
  if (target.kind !== "code" || target.path) return target;
  const tail = path.sep + path.join(...target.ref.split("/"));
  return copyRoot.endsWith(tail) ? { ...target, path: copyRoot.slice(0, -tail.length) } : target;
}

/** The reader a listing creates once: it shares the budget and the loaded index across every entry it decorates. */
export function lineageFactsReader(): (
  file: FactsFile,
  lineage: Lineage | null
) => { lineageFacts?: LineageFacts } {
  let index: CopiesIndex | undefined;
  const loaded = (): CopiesIndex => (index ??= loadCopiesIndex());
  let checks = 0;
  const stampOf = (root: string, unit: string): UnitStamp | null | undefined => {
    if (checks >= MAX_UNIT_CHECKS_PER_LISTING) return undefined;
    checks += 1;
    return unitStamp(root, unit);
  };
  const memo = new Map<string, LineageFacts | undefined>();
  const once = (key: string, compute: () => LineageFacts | undefined) => {
    if (!memo.has(key)) memo.set(key, compute());
    return memo.get(key);
  };

  const sourceOf = (copyRoot: string, lineage: Lineage, projectRoot: string) =>
    copySource(loaded(), copyRoot, lineage, projectRoot);

  const ofCopy = (copyRoot: string, lineage: Lineage | null, projectRoot: string) => {
    if (!lineage?.base) return undefined;
    const { base } = lineage;
    return once(`copy\0${copyRoot}`, () => {
      const source = sourceOf(copyRoot, lineage, projectRoot);
      const stamp = source ? stampOf(source.root, source.unit) : undefined;
      if (!source || stamp === undefined) return undefined;
      if (stamp === null) return { sourceGone: true };
      const changed = currentHash(source.root, source.unit, stamp) !== base.hash;
      return changed && stamp.modifiedAt >= base.modifiedAt
        ? { sourceNewer: { modifiedAt: stamp.modifiedAt } }
        : undefined;
    });
  };

  const ofSource = (sessionRoot: string, unit: string | null | undefined) => {
    if (!unit) return undefined;
    const root = path.resolve(sessionRoot);
    return once(`source\0${root}\0${unit}`, () => {
      const changed: NonNullable<LineageFacts["copiesNewer"]> = [];
      for (const record of loaded().ofSource(root, unit).slice(-MAX_COPIES_PER_PAGE)) {
        const lineage = readLineage(record.copyRoot);
        const stamp = lineage ? stampOf(record.copyRoot, "") : null;
        if (!lineage || !stamp) continue;
        if (currentHash(record.copyRoot, "", stamp) !== record.copyHash) {
          const target = copyTarget(record.copyRoot, lineage.target);
          changed.push({ target, modifiedAt: stamp.modifiedAt });
        }
      }
      return changed.length > 0 ? { copiesNewer: changed } : undefined;
    });
  };

  return (file, lineage) => {
    const parts: Array<LineageFacts | undefined> = [];
    if (file.sessionRoot && file.ref) {
      const [area, folder, inside] = file.ref.split("/");
      if (area && folder && inside !== undefined) {
        parts.push(ofCopy(path.join(file.sessionRoot, area, folder), lineage, file.projectRoot));
      }
      parts.push(ofSource(file.sessionRoot, file.unit));
    } else if (file.entryDir) {
      const covering = file.lineages?.find((entry) => entry.lineage === lineage);
      if (covering) {
        parts.push(ofCopy(path.join(file.entryDir, covering.root), lineage, file.projectRoot));
      }
    }
    const facts = Object.assign({}, ...parts) as LineageFacts;
    return Object.keys(facts).length > 0 ? { lineageFacts: facts } : {};
  };
}
