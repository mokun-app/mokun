/**
 * Copy and shape for Customize › Index — the Tauri twin of Swift
 * `KnowledgeIndexPresentation`. Pure: renders the runtime's
 * `getProjectKnowledgeStatus` breakdown and the `folderIndexProgress` scalar
 * as-is — no client-side walking, counting or re-attribution of files.
 */

import { abbreviateHomePath } from "./abbreviate-home-path.js";
import {
  folderIndexFraction,
  folderIndexSkipNotices,
  formatCount,
  formatDataSize,
  formatEta,
  isFolderIndexing,
  type FolderIndexProgressWire
} from "./folder-index-presentation.js";
import { uiText } from "../i18n/ui-text.js";
import { isRecord } from "./is-record.js";
import { trimTrailing } from "./char-trim.js";

/** A file the index could not read — named, never a bare message. */
export interface KnowledgeFileError {
  path: string;
  error: string;
}

/** Index rows attributed to one place (a folder, or the rows no folder owns). */
export interface KnowledgeFileStats {
  fileCount: number;
  chunkCount: number;
  /** Milliseconds since the epoch. */
  lastIndexedAt: number | null;
  errorCount: number;
  /** Newest first, capped by the runtime. */
  errors: KnowledgeFileError[];
}

export interface KnowledgeSourceStatus extends KnowledgeFileStats {
  path: string;
  label: string;
  /** `document` | `read-only` | `code`; unknown kinds read as a folder. */
  kind: string;
}

/** Tolerant view of the `getProjectKnowledgeStatus` result. */
export interface KnowledgeIndexStatus {
  available: boolean;
  enabled: boolean;
  fileCount: number;
  chunkCount: number;
  lastIndexedAt: number | null;
  lastError: string | null;
  /** Older runtimes send no breakdown: an empty list. */
  sources: KnowledgeSourceStatus[];
  other: KnowledgeFileStats | null;
  /** Database size on disk; null from older runtimes. */
  storageBytes: number | null;
  /** Passages with a vector; null from older runtimes. */
  embeddedChunkCount: number | null;
  /** Chunks that get a vector at all (source code does not); null from older runtimes. */
  embeddableChunkCount: number | null;
  /** False when semantic search is off; null from older runtimes. */
  embeddingsEnabled: boolean | null;
  /** Indexing is paused, persisted across restarts; false from older runtimes. */
  paused: boolean;
}

export type KnowledgeIndexRowState =
  { kind: "ready" } | { kind: "notIndexedYet" } | { kind: "issues"; count: number };

export interface KnowledgeIndexErrorRow {
  /** Absolute path (opens in the file manager). */
  path: string;
  /** Path inside its folder, as the list shows it. */
  file: string;
  message: string;
}

export interface KnowledgeIndexRow {
  id: string;
  title: string;
  kindText: string;
  /** Folder path for display (`~/…`), or an explanation for the leftover row. */
  detail: string;
  countsText: string;
  indexedText: string | null;
  state: KnowledgeIndexRowState;
  errors: KnowledgeIndexErrorRow[];
  /** Folder to reveal in the file manager; null for the leftover row. */
  folderPath: string | null;
}

/** The pass that is running, paused or just finished (one pass covers every folder). */
export interface KnowledgeIndexActivity {
  title: string;
  subtitle: string;
  fraction: number;
  etaText: string | null;
  isPaused: boolean;
  /** Pause / Resume applies: a running or paused pass, not a finished one. */
  canPause: boolean;
  /** The progress bar shows: a running or paused pass. */
  showsBar: boolean;
  /** What the pass leaves out on purpose: cloud-only files, the file cap. */
  notices: string[];
}

export type KnowledgeIndexEmpty = "none" | "searchOff" | "nothingIndexed";

export interface KnowledgeIndexPresentation {
  rows: KnowledgeIndexRow[];
  empty: KnowledgeIndexEmpty;
  activity: KnowledgeIndexActivity | null;
  /** Index size and meaning-search coverage, one line each; empty for an older runtime. */
  summary: string[];
}

export type KnowledgeIndexClearKind = "rebuild" | "clear";

export interface KnowledgeIndexConfirmation {
  title: string;
  message: string;
  confirmLabel: string;
  destructive: boolean;
}

/** Texts of the "Rebuild index" / "Delete index" confirmations; delete is the destructive one. */
export function knowledgeIndexConfirmation(
  kind: KnowledgeIndexClearKind
): KnowledgeIndexConfirmation {
  return kind === "rebuild"
    ? {
        title: uiText("app.domain.knowledge.confirm.rebuild.title"),
        message: uiText("app.domain.knowledge.confirm.rebuild.message"),
        confirmLabel: uiText("app.domain.knowledge.confirm.rebuild.confirm"),
        destructive: false
      }
    : {
        title: uiText("app.domain.knowledge.confirm.clear.title"),
        message: uiText("app.domain.knowledge.confirm.clear.message"),
        confirmLabel: uiText("app.domain.knowledge.confirm.clear.confirm"),
        destructive: true
      };
}

export function knowledgeIndexActionLabel(kind: KnowledgeIndexClearKind | "failed"): string {
  switch (kind) {
    case "rebuild":
      return uiText("app.domain.knowledge.actions.rebuild");
    case "clear":
      return uiText("app.domain.knowledge.actions.clear");
    case "failed":
      return uiText("app.domain.knowledge.actions.failed");
  }
}

function summaryLines(status: KnowledgeIndexStatus): string[] {
  const lines: string[] = [];
  if (status.storageBytes !== null) {
    lines.push(
      uiText("app.domain.knowledge.summary.storage", { size: formatDataSize(status.storageBytes) })
    );
  }
  // Source code gets no vector; an older runtime reports no such total and counts every chunk.
  const embeddable = status.embeddableChunkCount ?? status.chunkCount;
  if (status.embeddingsEnabled === false) {
    lines.push(uiText("app.domain.knowledge.summary.embeddedOff"));
  } else if (status.embeddedChunkCount !== null && embeddable > 0) {
    lines.push(
      uiText("app.domain.knowledge.summary.embedded", {
        done: formatCount(status.embeddedChunkCount),
        total: formatCount(embeddable)
      })
    );
  }
  return lines;
}

const count = (raw: Record<string, unknown>, key: string): number =>
  typeof raw[key] === "number" && Number.isFinite(raw[key]) ? (raw[key] as number) : 0;

const optionalCount = (raw: Record<string, unknown>, key: string): number | null =>
  typeof raw[key] === "number" && Number.isFinite(raw[key]) && raw[key] >= 0
    ? (raw[key] as number)
    : null;

const timestamp = (raw: Record<string, unknown>, key: string): number | null =>
  typeof raw[key] === "number" && Number.isFinite(raw[key]) ? (raw[key] as number) : null;

function readErrors(value: unknown): KnowledgeFileError[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    isRecord(entry) && typeof entry.path === "string"
      ? [{ path: entry.path, error: typeof entry.error === "string" ? entry.error : "" }]
      : []
  );
}

function readStats(raw: Record<string, unknown>): KnowledgeFileStats {
  return {
    fileCount: count(raw, "fileCount"),
    chunkCount: count(raw, "chunkCount"),
    lastIndexedAt: timestamp(raw, "lastIndexedAt"),
    errorCount: count(raw, "errorCount"),
    errors: readErrors(raw.errors)
  };
}

/** Tolerant decode of the IPC result (unknown → null; missing breakdown → empty). */
export function readKnowledgeIndexStatus(value: unknown): KnowledgeIndexStatus | null {
  if (!isRecord(value)) return null;
  const sources = Array.isArray(value.sources)
    ? value.sources.flatMap((entry): KnowledgeSourceStatus[] =>
        isRecord(entry) && typeof entry.path === "string"
          ? [
              {
                ...readStats(entry),
                path: entry.path,
                label: typeof entry.label === "string" ? entry.label : entry.path,
                kind: typeof entry.kind === "string" ? entry.kind : "read-only"
              }
            ]
          : []
      )
    : [];
  return {
    available: value.available === true,
    enabled: value.enabled === true,
    fileCount: count(value, "fileCount"),
    chunkCount: count(value, "chunkCount"),
    lastIndexedAt: timestamp(value, "lastIndexedAt"),
    lastError:
      typeof value.lastError === "string" && value.lastError.length > 0 ? value.lastError : null,
    sources,
    other: isRecord(value.other) ? readStats(value.other) : null,
    storageBytes: optionalCount(value, "storageBytes"),
    embeddedChunkCount: optionalCount(value, "embeddedChunkCount"),
    embeddableChunkCount: optionalCount(value, "embeddableChunkCount"),
    embeddingsEnabled:
      typeof value.embeddingsEnabled === "boolean" ? value.embeddingsEnabled : null,
    paused: value.paused === true
  };
}

/** Result of `clearProjectKnowledgeIndex`; null when the runtime refused or sent garbage. */
export interface KnowledgeIndexClearResult {
  storageBytes: number | null;
  paused: boolean;
}

export function readKnowledgeIndexClearResult(value: unknown): KnowledgeIndexClearResult | null {
  if (!isRecord(value) || value.success !== true) return null;
  return { storageBytes: optionalCount(value, "storageBytes"), paused: value.paused === true };
}

export function knowledgeKindText(kind: string): string {
  switch (kind) {
    case "document":
      return uiText("app.domain.knowledge.kind.document");
    case "code":
      return uiText("app.domain.knowledge.kind.code");
    default:
      return uiText("app.domain.knowledge.kind.folder");
  }
}

export function knowledgeCountsText(files: number, chunks: number): string {
  if (files <= 0) return uiText("app.domain.knowledge.notIndexed");
  return uiText("app.domain.knowledge.counts", {
    files: uiText("app.domain.knowledge.files", { count: files, formatted: formatCount(files) }),
    passages: uiText("app.domain.knowledge.passages", {
      count: chunks,
      formatted: formatCount(chunks)
    })
  });
}

/** "just now", "5m ago", "3h ago", "2d ago" — the Settings date rhythm. */
export function knowledgeRelativeTime(ms: number, now: number): string {
  const diff = (now - ms) / 1000;
  if (diff < 60) return uiText("app.domain.knowledge.justNow");
  if (diff < 3600)
    return uiText("app.domain.knowledge.minutesAgo", { count: Math.floor(diff / 60) });
  if (diff < 86400)
    return uiText("app.domain.knowledge.hoursAgo", { count: Math.floor(diff / 3600) });
  return uiText("app.domain.knowledge.daysAgo", { count: Math.floor(diff / 86400) });
}

function rowState(files: number, errors: number): KnowledgeIndexRowState {
  if (errors > 0) return { kind: "issues", count: errors };
  return files > 0 ? { kind: "ready" } : { kind: "notIndexedYet" };
}

function errorRow(error: KnowledgeFileError, root: string | null): KnowledgeIndexErrorRow {
  let file = error.path.split(/[/\\]/).filter(Boolean).pop() ?? error.path;
  if (root) {
    const base = trimTrailing(root, "/\\");
    if (error.path.startsWith(`${base}/`) || error.path.startsWith(`${base}\\`)) {
      file = error.path.slice(base.length + 1);
    }
  }
  return { path: error.path, file, message: error.error };
}

const indexedText = (lastIndexedAt: number | null, now: number): string | null =>
  lastIndexedAt === null
    ? null
    : uiText("app.domain.knowledge.indexed", { when: knowledgeRelativeTime(lastIndexedAt, now) });

function sourceRow(source: KnowledgeSourceStatus, now: number, home: string): KnowledgeIndexRow {
  return {
    id: source.path,
    title: source.label,
    kindText: knowledgeKindText(source.kind),
    detail: abbreviateHomePath(source.path, home),
    countsText: knowledgeCountsText(source.fileCount, source.chunkCount),
    indexedText: indexedText(source.lastIndexedAt, now),
    state: rowState(source.fileCount, source.errorCount),
    errors: source.errors.map((error) => errorRow(error, source.path)),
    folderPath: source.path
  };
}

function leftoverRow(stats: KnowledgeFileStats, now: number): KnowledgeIndexRow {
  return {
    id: "other",
    title: uiText("app.domain.knowledge.leftover.title"),
    kindText: uiText("app.domain.knowledge.leftover.kind"),
    detail: uiText("app.domain.knowledge.leftover.detail"),
    countsText: knowledgeCountsText(stats.fileCount, stats.chunkCount),
    indexedText: indexedText(stats.lastIndexedAt, now),
    state: rowState(stats.fileCount, stats.errorCount),
    errors: stats.errors.map((error) => errorRow(error, null)),
    folderPath: null
  };
}

function activity(
  progress: FolderIndexProgressWire | null,
  persistedPaused: boolean
): KnowledgeIndexActivity | null {
  const notices =
    progress && progress.stage !== "idle" ? folderIndexSkipNotices(progress.skipped) : [];
  const searchable =
    progress && progress.totalFiles > 0
      ? uiText("app.domain.knowledge.activity.searchable", {
          searchable: formatCount(progress.searchableFiles),
          total: formatCount(progress.totalFiles)
        })
      : null;
  // Pause is persisted: it holds across restarts, with or without a pass to show.
  if (persistedPaused || progress?.stage === "paused") {
    return {
      title: uiText("app.domain.knowledge.activity.paused"),
      subtitle: searchable ?? uiText("app.domain.knowledge.activity.pausedHint"),
      fraction: progress ? folderIndexFraction(progress) : 0,
      etaText: null,
      isPaused: true,
      canPause: true,
      showsBar: true,
      notices
    };
  }
  if (!progress) return null;
  if (isFolderIndexing(progress)) {
    return {
      title: uiText("app.domain.knowledge.activity.indexing"),
      subtitle: searchable ?? uiText("app.domain.knowledge.activity.looking"),
      fraction: folderIndexFraction(progress),
      etaText: progress.etaSeconds === null ? null : formatEta(progress.etaSeconds),
      isPaused: false,
      canPause: true,
      showsBar: true,
      notices
    };
  }
  if (progress.stage === "ready" && progress.totalFiles > 0) {
    return {
      title: uiText("app.domain.folderIndex.status.ready"),
      subtitle: uiText("app.domain.folderIndex.subtitle.allSearchable", {
        count: progress.totalFiles,
        total: formatCount(progress.totalFiles)
      }),
      fraction: 1,
      etaText: null,
      isPaused: false,
      canPause: false,
      showsBar: false,
      notices
    };
  }
  return null;
}

/**
 * `home` is the native shell's home directory; empty when unknown, which
 * leaves paths unabbreviated.
 */
export function presentKnowledgeIndex(
  status: KnowledgeIndexStatus,
  progress: FolderIndexProgressWire | null,
  options: { now?: number; home?: string } = {}
): KnowledgeIndexPresentation {
  const now = options.now ?? Date.now();
  const home = options.home ?? "";
  if (!status.enabled) return { rows: [], empty: "searchOff", activity: null, summary: [] };
  const rows = status.sources.map((source) => sourceRow(source, now, home));
  if (status.other) rows.push(leftoverRow(status.other, now));
  return {
    rows,
    empty: rows.length === 0 ? "nothingIndexed" : "none",
    activity: activity(progress, status.paused),
    summary: summaryLines(status)
  };
}
