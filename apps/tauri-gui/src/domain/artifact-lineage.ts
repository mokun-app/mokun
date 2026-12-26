/**
 * Where a copied artifact came from (`lineage` on `listChatFiles`,
 * `listProjectArtifacts` and `listChatArtifactPreviews` pages, and on the
 * `copy` entry of `designPageHistory`): the runtime's record of every move of a
 * page between surfaces (`tools/artifact/artifact-lineage.ts`). A copy, never a live
 * link. Decode only; the runtime owns the record, clients word it.
 */

import { isRecord } from "./is-record.js";

export type ArtifactLineageKind = "chat" | "design" | "library" | "workspace";
export type ArtifactLineageTargetKind = "design" | "library" | "code";

export interface ArtifactLineageSource {
  kind: ArtifactLineageKind;
  projectId?: string;
  sessionId?: string;
  /** The source unit or page: a session / library ref, or a path inside the workspace. */
  ref?: string;
  /** `workspace`: absolute path of the workspace. */
  path?: string;
  /** The page's title, or the design's name. */
  title?: string;
  /** `design`: the design folder (UI: project) the design sat in. */
  folderName?: string;
}

export interface ArtifactLineageTarget {
  kind: ArtifactLineageTargetKind;
  projectId?: string;
  sessionId?: string;
  ref: string;
  path?: string;
}

export interface ArtifactLineageView {
  source: ArtifactLineageSource;
  /** The source unit's version at copy time; absent on a record an earlier build wrote. */
  base?: { hash: string; modifiedAt: number };
  target: ArtifactLineageTarget;
  /** Milliseconds since the epoch; 0 when the record has no time. */
  at: number;
}

const SOURCE_KINDS: readonly string[] = ["chat", "design", "library", "workspace"];
const TARGET_KINDS: readonly string[] = ["design", "library", "code"];

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function optional<K extends string>(key: K, value: string | undefined): { [P in K]?: string } {
  return (value === undefined ? {} : { [key]: value }) as { [P in K]?: string };
}

function readSource(value: unknown): ArtifactLineageSource | null {
  if (!isRecord(value) || typeof value.kind !== "string" || !SOURCE_KINDS.includes(value.kind)) {
    return null;
  }
  return {
    kind: value.kind as ArtifactLineageKind,
    ...optional("projectId", text(value.projectId)),
    ...optional("sessionId", text(value.sessionId)),
    ...optional("ref", text(value.ref)),
    ...optional("path", text(value.path)),
    ...optional("title", text(value.title)),
    ...optional("folderName", text(value.folderName))
  };
}

function readTarget(value: unknown): ArtifactLineageTarget | null {
  const ref = isRecord(value) ? text(value.ref) : undefined;
  if (!isRecord(value) || !ref || typeof value.kind !== "string") return null;
  if (!TARGET_KINDS.includes(value.kind)) return null;
  return {
    kind: value.kind as ArtifactLineageTargetKind,
    ref,
    ...optional("projectId", text(value.projectId)),
    ...optional("sessionId", text(value.sessionId)),
    ...optional("path", text(value.path))
  };
}

/** A `lineage` of an answer; null when absent or malformed. */
export function readArtifactLineage(value: unknown): ArtifactLineageView | null {
  if (!isRecord(value)) return null;
  const source = readSource(value.source);
  const target = readTarget(value.target);
  if (!source || !target) return null;
  const base = isRecord(value.base) ? value.base : null;
  const at = typeof value.at === "string" ? Date.parse(value.at) : Number.NaN;
  return {
    source,
    target,
    ...(base && typeof base.hash === "string" && typeof base.modifiedAt === "number"
      ? { base: { hash: base.hash, modifiedAt: base.modifiedAt } }
      : {}),
    at: Number.isFinite(at) ? at : 0
  };
}

/** The same lineage in a spread-ready shape (`...lineageField(entry.lineage)`). */
export function lineageField(value: unknown): { lineage?: ArtifactLineageView } {
  const lineage = readArtifactLineage(value);
  return lineage ? { lineage } : {};
}

/** Equal lineage (a re-read listing keeps the catalog's reference while nothing changed). */
export function sameLineage(
  a: ArtifactLineageView | undefined,
  b: ArtifactLineageView | undefined
): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * What the runtime says about a copy's link to its source
 * (`lineageFacts`, `chat/artifact-lineage-facts.ts`): data only, clients word it.
 */
export interface ArtifactLineageFactsView {
  /** The copy's source changed after the copy was taken. */
  sourceNewer?: { modifiedAt: number };
  /** The copy's source no longer exists. */
  sourceGone?: true;
  /** Copies of this page that changed since they were taken. */
  copiesNewer?: Array<{ target: ArtifactLineageTarget; modifiedAt: number }>;
}

/** A `lineageFacts` of an answer; null when absent, malformed or empty. */
export function readArtifactLineageFacts(value: unknown): ArtifactLineageFactsView | null {
  if (!isRecord(value)) return null;
  const newer = isRecord(value.sourceNewer) ? value.sourceNewer.modifiedAt : undefined;
  const copies = Array.isArray(value.copiesNewer)
    ? value.copiesNewer.flatMap((entry) => {
        const target = isRecord(entry) ? readTarget(entry.target) : null;
        return isRecord(entry) && target && typeof entry.modifiedAt === "number"
          ? [{ target, modifiedAt: entry.modifiedAt }]
          : [];
      })
    : [];
  const facts: ArtifactLineageFactsView = {
    ...(typeof newer === "number" && Number.isFinite(newer)
      ? { sourceNewer: { modifiedAt: newer } }
      : {}),
    ...(value.sourceGone === true ? { sourceGone: true as const } : {}),
    ...(copies.length > 0 ? { copiesNewer: copies } : {})
  };
  return Object.keys(facts).length > 0 ? facts : null;
}

/** The same facts in a spread-ready shape (`...lineageFactsField(entry.lineageFacts)`). */
export function lineageFactsField(value: unknown): { lineageFacts?: ArtifactLineageFactsView } {
  const facts = readArtifactLineageFacts(value);
  return facts ? { lineageFacts: facts } : {};
}

/** Equal facts (a re-read listing keeps the catalog's reference while nothing changed). */
export function sameLineageFacts(
  a: ArtifactLineageFactsView | undefined,
  b: ArtifactLineageFactsView | undefined
): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
