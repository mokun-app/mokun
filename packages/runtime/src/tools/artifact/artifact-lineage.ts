import fs from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../../utils/atomic-write.js";
import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { openHarnessOwnedDirSync } from "../../utils/harness-fs.js";
import { isValidSessionId } from "../../workspace/session-id.js";

/**
 * Lineage: where a copied artifact unit came from, kept with the copy in
 * `<copy root>/.mokun/lineage.json` — the one record every copy site writes
 * through `chat/design-unit-copy.ts` (open in Design, a repo or code mockup
 * into Design, a design handed to a chat project's library or to code), and the
 * record of a file a chat kept in the project (`kept`, written by
 * `chat/chat-keep.ts`; a move, not a copy). A copy, never a live link: the record only says what the copy
 * was taken from and at which version, so "is the source newer?" is a
 * comparison of `base` with the source as it is now.
 */

export const LINEAGE_FILE = path.join(".mokun", "lineage.json");

/** The record an earlier build wrote for a library entry; read as a lineage, never written. */
const LEGACY_PROMOTION_FILE = path.join(".mokun", "promoted.json");

export type LineageKind = "chat" | "design" | "library" | "workspace";

/** What a copy was taken from. Also the `design.origin` of a design started from a page. */
export interface LineageSource {
  kind: LineageKind;
  /** Chat project, design or library project holding the source. */
  projectId?: string;
  sessionId?: string;
  /** The source unit or page: a session / library ref, or a `/`-separated path inside the workspace. */
  ref?: string;
  /** `workspace`: absolute path of the workspace. */
  path?: string;
  /** Display name: the page's title, or the design's name. */
  title?: string;
  /** `design`: the design folder (UI "Project") the design sat in. */
  folderName?: string;
}

/** The source unit's version at copy time: what a later read compares the source with. */
export interface LineageBase {
  /** SHA-256 over the unit's files (paths and bytes, `.mokun/` left out). */
  hash: string;
  /** Newest file time of the unit, epoch milliseconds. */
  modifiedAt: number;
}

export type LineageTargetKind = "design" | "library" | "code";

/** Where the copy sits: the unit root of the copy. */
export interface LineageTarget {
  kind: LineageTargetKind;
  /** `design` and `library`: the project that holds the copy. */
  projectId?: string;
  /** `design`: the chat of the design that holds it. */
  sessionId?: string;
  /** The copy's root: `artifacts/<folder>`, `library/<name>[/pages/<folder>]`, or (code) the path inside the workspace. */
  ref: string;
  /** `code`: absolute path of the workspace. */
  path?: string;
}

export interface Lineage {
  source: LineageSource;
  /** Absent only on a record an earlier build wrote. */
  base?: LineageBase;
  target: LineageTarget;
  /** ISO time of the copy. */
  at: string;
  /**
   * The entry is the chat's own file moved into the project ("Keep"), not a copy:
   * it has no source to compare with (no `base`), so no listing reports a source
   * that changed or vanished. `source` is the chat and unit it was made in.
   */
  kept?: true;
  /** `kept`: what the unit itself was copied from before it was kept (provenance only). */
  upstream?: LineageSource;
}

/**
 * Longest title a source carries (dump size, not a window size).
 * @provenance cap
 */
const MAX_TITLE_LATIN_CHARS = 120;

/**
 * Longest path or ref a source carries (the platform path limit).
 * @provenance external
 */
const MAX_PATH_CHARS = 4096;

const KINDS: readonly LineageKind[] = ["chat", "design", "library", "workspace"];
const TARGET_KINDS: readonly LineageTargetKind[] = ["design", "library", "code"];

/** An id names one directory — never a path (slugs keep letters of every script). */
const PROJECT_ID = /^[^\\/\0]{1,200}$/u;

function str(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

function pathValue(value: unknown): string | undefined {
  const text = str(value);
  return text && text.length <= MAX_PATH_CHARS ? text : undefined;
}

function absolutePath(value: unknown): string | undefined {
  const text = pathValue(value);
  return text && path.isAbsolute(text) ? text : undefined;
}

function projectId(value: unknown): string | undefined {
  const text = str(value);
  return text && PROJECT_ID.test(text) && text !== "." && text !== ".." ? text : undefined;
}

function title(value: unknown): string | undefined {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  const cut = text.slice(0, latinEquivalentCutIndex(text, MAX_TITLE_LATIN_CHARS));
  return cut || undefined;
}

/**
 * A source from disk or a client; null when it names nothing a copy could have
 * come from. A record without `kind` is an earlier build's chat `origin`.
 */
export function normalizeLineageSource(raw: unknown): LineageSource | null {
  if (!isRecord(raw)) return null;
  const kind = raw.kind === undefined ? "chat" : KINDS.find((candidate) => candidate === raw.kind);
  if (!kind) return null;
  const id = projectId(raw.projectId);
  const sessionId = isValidSessionId(raw.sessionId) ? raw.sessionId : undefined;
  const workspace = absolutePath(raw.path);
  if (kind === "workspace" ? !workspace : kind === "design" && !id) return null;
  if (kind === "chat" && !sessionId) return null;
  const ref = pathValue(raw.ref);
  const name = title(raw.title);
  const folderName = title(raw.folderName);
  return {
    kind,
    ...(id ? { projectId: id } : {}),
    ...(sessionId ? { sessionId } : {}),
    ...(ref ? { ref } : {}),
    ...(kind === "workspace" && workspace ? { path: workspace } : {}),
    ...(name ? { title: name } : {}),
    ...(folderName ? { folderName } : {})
  };
}

function normalizeBase(raw: unknown): LineageBase | undefined {
  if (!isRecord(raw) || typeof raw.hash !== "string" || !/^[0-9a-f]{64}$/.test(raw.hash)) {
    return undefined;
  }
  const modifiedAt = typeof raw.modifiedAt === "number" ? raw.modifiedAt : 0;
  return { hash: raw.hash, modifiedAt: Number.isFinite(modifiedAt) ? modifiedAt : 0 };
}

function normalizeTarget(raw: unknown): LineageTarget | null {
  if (!isRecord(raw)) return null;
  const kind = TARGET_KINDS.find((candidate) => candidate === raw.kind);
  const ref = pathValue(raw.ref);
  if (!kind || !ref) return null;
  const id = projectId(raw.projectId);
  const sessionId = isValidSessionId(raw.sessionId) ? raw.sessionId : undefined;
  const workspace = absolutePath(raw.path);
  return {
    kind,
    ...(id ? { projectId: id } : {}),
    ...(sessionId ? { sessionId } : {}),
    ref,
    ...(kind === "code" && workspace ? { path: workspace } : {})
  };
}

function normalizeLineage(raw: unknown): Lineage | null {
  if (!isRecord(raw)) return null;
  const source = normalizeLineageSource(raw.source);
  const target = normalizeTarget(raw.target);
  if (!source || !target) return null;
  const base = normalizeBase(raw.base);
  const at = typeof raw.at === "string" && !Number.isNaN(Date.parse(raw.at)) ? raw.at : "";
  const upstream = raw.kept === true ? normalizeLineageSource(raw.upstream) : null;
  return {
    source,
    target,
    ...(base ? { base } : {}),
    at,
    ...(raw.kept === true ? { kept: true as const } : {}),
    ...(upstream ? { upstream } : {})
  };
}

/** An earlier build's `.mokun/promoted.json` (a chat promotion or a design hand-off), as a lineage of the library entry. */
function legacyLineage(entryDir: string, raw: unknown): Lineage | null {
  if (!isRecord(raw)) return null;
  const target: LineageTarget = { kind: "library", ref: `library/${path.basename(entryDir)}` };
  if (raw.kind === "design") {
    const id = projectId(raw.designProjectId);
    const name = title(raw.designName);
    if (!id || !name) return null;
    const folderName = title(raw.folderName);
    const at = typeof raw.handedOffAt === "string" ? raw.handedOffAt : "";
    return {
      source: { kind: "design", projectId: id, title: name, ...(folderName ? { folderName } : {}) },
      target,
      at
    };
  }
  const sessionId = isValidSessionId(raw.sessionId) ? raw.sessionId : undefined;
  const ref = pathValue(raw.source);
  if (!sessionId || !ref) return null;
  const at = typeof raw.promotedAt === "string" ? raw.promotedAt : "";
  return { source: { kind: "chat", sessionId, ref }, target, at };
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      noteSuppressedError("artifact-lineage.read", error, "probe");
    }
    return undefined;
  }
}

/** The lineage of the copy rooted at `copyRoot`; null when it has none or an unreadable one. */
export function readLineage(copyRoot: string): Lineage | null {
  const raw = readJson(path.join(copyRoot, LINEAGE_FILE));
  if (raw !== undefined) return normalizeLineage(raw);
  return legacyLineage(copyRoot, readJson(path.join(copyRoot, LEGACY_PROMOTION_FILE)));
}

/** Whether a lineage file sits in `copyRoot` (the copies index prunes copies whose lineage is gone). */
export function hasLineage(copyRoot: string): boolean {
  return fs.existsSync(path.join(copyRoot, LINEAGE_FILE));
}

/**
 * A copy in code sits in the user's repository and is committed with it: its
 * record holds nothing that names this machine or a chat. Mokun's own copies
 * index keeps where the source and the copy are.
 */
function writtenRecord(lineage: Lineage): Lineage {
  if (lineage.target.kind !== "code") return lineage;
  const { sessionId: _chat, path: _folder, ...source } = lineage.source;
  const { path: _workspace, sessionId: _session, ...target } = lineage.target;
  return { ...lineage, source, target };
}

/** Write the lineage into a copy root (its `.mokun/` created when missing). */
export function writeLineage(copyRoot: string, lineage: Lineage): void {
  openHarnessOwnedDirSync(copyRoot, ".mokun");
  writeFileAtomic(
    path.join(copyRoot, LINEAGE_FILE),
    JSON.stringify(writtenRecord(lineage), null, 2)
  );
}

/** Delete the record of the copy rooted at `copyRoot` (an earlier build's too); its files stay. */
export function removeLineage(copyRoot: string): void {
  for (const file of [LINEAGE_FILE, LEGACY_PROMOTION_FILE]) {
    fs.rmSync(path.join(copyRoot, file), { force: true });
  }
}

/** What a client shows as "from <design>" on a handed-off entry; derived from the entry's lineage. */
export interface DesignHandoffSource {
  designProjectId: string;
  designName: string;
  /** The design folder (UI "Project") the design sat in at hand-off. */
  folderName?: string;
  handedOffAt: string;
}

/** The wire fields a library file derives from its lineage (`handedOffFrom` and `sourceSessionId` predate `lineage` and stay for clients that read them). */
export function lineageWireFields(lineage: Lineage | null): {
  lineage?: Lineage;
  sourceSessionId?: string;
  handedOffFrom?: DesignHandoffSource;
} {
  if (!lineage) return {};
  const { source } = lineage;
  return {
    lineage,
    ...(source.kind === "chat" && source.sessionId ? { sourceSessionId: source.sessionId } : {}),
    ...(source.kind === "design" && source.projectId && source.title
      ? {
          handedOffFrom: {
            designProjectId: source.projectId,
            designName: source.title,
            ...(source.folderName ? { folderName: source.folderName } : {}),
            handedOffAt: lineage.at
          }
        }
      : {})
  };
}
