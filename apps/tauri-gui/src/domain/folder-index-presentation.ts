/**
 * Working-folder index UI copy — the
 * Tauri twin of Swift `FolderIndexPresentation`. Renders only the runtime's
 * `folderIndexProgress` scalar: no client timing, counting or re-derived state;
 * plain language; an ETA only once the runtime measured one.
 */

import { uiText } from "../i18n/ui-text.js";
import { formatLocale } from "./ui-locale.js";
import { isRecord } from "./is-record.js";

export interface FolderIndexStageCount {
  done: number;
  total: number;
}

export interface FolderIndexDurations {
  scanning: number;
  extracting: number;
  ocr: number;
  embedding: number;
  /** Embedding model start, measured apart from `embedding`; absent from older runtimes. */
  modelLoad?: number;
}

/** Files the pass left out on purpose; absent from older runtimes (read as zeros). */
export interface FolderIndexSkipped {
  /** Online-only placeholders: never downloaded. */
  cloudOnlyFiles: number;
  cloudOnlyBytes: number;
  /** More admissible files than `maxFiles`. */
  limitReached: boolean;
  maxFiles: number;
}

export interface FolderIndexProgressWire {
  stage: string;
  stages: {
    scanning: FolderIndexStageCount;
    extracting: FolderIndexStageCount;
    ocr: FolderIndexStageCount;
    embedding: FolderIndexStageCount;
  };
  currentFile: string | null;
  searchableFiles: number;
  totalFiles: number;
  etaSeconds: number | null;
  reason: {
    kind: string;
    files?: number;
    pages?: number;
    secPerPage?: number;
    bytes?: number;
  } | null;
  errors: { count: number; first: string[] };
  /** Files read with a limitation (embedded objects not opened); absent from older runtimes. */
  partial?: { count: number; first: string[] };
  skipped: FolderIndexSkipped;
  durationsMs?: FolderIndexDurations;
}

export type FolderIndexBadge =
  { kind: "percent"; value: number } | { kind: "ready" } | { kind: "paused" } | { kind: "warning" };
export type FolderIndexStageState = "done" | "active" | "pending";

export interface FolderIndexStageRow {
  id: string;
  title: string;
  state: FolderIndexStageState;
  countText: string;
  durationText: string | null;
  fraction: number;
}

export interface FolderIndexPresentation {
  folderName: string;
  fraction: number;
  badge: FolderIndexBadge;
  title: string;
  subtitle: string;
  etaText: string | null;
  /** Short state word once the pass is over or paused ("Index ready", "Paused"); null while it runs. */
  statusLabel: string | null;
  /** What the pass leaves out on purpose: cloud-only files, the file cap. */
  notices: string[];
  stages: FolderIndexStageRow[];
  currentFile: string | null;
  whyText: string | null;
  errors: Array<{ file: string; message: string }>;
  errorCount: number;
  /** Searchable files the runtime read only partly. */
  partials: Array<{ file: string; message: string }>;
  partialCount: number;
  canPause: boolean;
  isPaused: boolean;
  accessibilityLabel: string;
}

const INDEXING = new Set(["scanning", "extracting", "embedding"]);

function isStageCount(value: unknown): value is FolderIndexStageCount {
  return (
    Boolean(value) &&
    typeof (value as FolderIndexStageCount).done === "number" &&
    typeof (value as FolderIndexStageCount).total === "number"
  );
}

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;

function readSkipped(value: unknown): FolderIndexSkipped {
  const raw = isRecord(value) ? value : {};
  return {
    cloudOnlyFiles: count(raw.cloudOnlyFiles),
    cloudOnlyBytes: count(raw.cloudOnlyBytes),
    limitReached: raw.limitReached === true,
    maxFiles: count(raw.maxFiles)
  };
}

/** Tolerant decode of the patchable scalar (unknown → null). */
export function readFolderIndexProgress(value: unknown): FolderIndexProgressWire | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const stages = v.stages as Record<string, unknown> | undefined;
  if (
    typeof v.stage !== "string" ||
    !stages ||
    !["scanning", "extracting", "ocr", "embedding"].every((k) => isStageCount(stages[k]))
  )
    return null;
  const errors = v.errors as { count?: unknown; first?: unknown } | undefined;
  const partial = v.partial as { count?: unknown; first?: unknown } | undefined;
  return {
    stage: v.stage,
    stages: stages as FolderIndexProgressWire["stages"],
    currentFile: typeof v.currentFile === "string" ? v.currentFile : null,
    searchableFiles: typeof v.searchableFiles === "number" ? v.searchableFiles : 0,
    totalFiles: typeof v.totalFiles === "number" ? v.totalFiles : 0,
    etaSeconds: typeof v.etaSeconds === "number" ? v.etaSeconds : null,
    reason:
      v.reason && typeof v.reason === "object"
        ? (v.reason as FolderIndexProgressWire["reason"])
        : null,
    errors: {
      count: typeof errors?.count === "number" ? errors.count : 0,
      first: Array.isArray(errors?.first)
        ? errors.first.filter((e): e is string => typeof e === "string")
        : []
    },
    ...(partial && typeof partial.count === "number"
      ? {
          partial: {
            count: partial.count,
            first: Array.isArray(partial.first)
              ? partial.first.filter((e): e is string => typeof e === "string")
              : []
          }
        }
      : {}),
    skipped: readSkipped(v.skipped),
    ...(v.durationsMs && typeof v.durationsMs === "object"
      ? { durationsMs: v.durationsMs as FolderIndexDurations }
      : {})
  };
}

export function formatCount(n: number): string {
  return new Intl.NumberFormat(formatLocale).format(n);
}

/** "412 MB", "2.4 GB" — decimal units, one decimal below 10, written as the UI's locale does. */
export function formatDataSize(bytes: number, locale: string = formatLocale): string {
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  const decimals = value >= 10 ? 0 : 1;
  const number = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  }).format(value);
  return `${number} ${units[unit]}`;
}

/** What the index leaves out on purpose — the same wording in the plan and the progress. */
export function folderIndexSkipNotices(skipped: FolderIndexSkipped): string[] {
  const notices: string[] = [];
  if (skipped.cloudOnlyFiles > 0) {
    notices.push(
      uiText("app.domain.folderIndexPlan.cloudOnly", {
        count: skipped.cloudOnlyFiles,
        formatted: formatCount(skipped.cloudOnlyFiles)
      })
    );
  }
  if (skipped.limitReached && skipped.maxFiles > 0) {
    notices.push(
      uiText("app.domain.folderIndexPlan.limit", { max: formatCount(skipped.maxFiles) })
    );
  }
  return notices;
}

export function formatEta(seconds: number): string | null {
  if (seconds <= 0) return null;
  if (seconds < 60) {
    return uiText("app.domain.folderIndex.eta.seconds", {
      seconds: Math.max(10, Math.round(seconds / 10) * 10)
    });
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return uiText("app.domain.folderIndex.eta.minutes", { minutes });
  const hours = Math.floor(minutes / 60);
  const rest = Math.round((minutes % 60) / 10) * 10;
  return rest === 0 || rest === 60
    ? uiText("app.domain.folderIndex.eta.hours", { hours: hours + (rest === 60 ? 1 : 0) })
    : uiText("app.domain.folderIndex.eta.hoursMinutes", { hours, minutes: rest });
}

function formatDuration(ms: number | undefined): string | null {
  if (ms === undefined || ms < 1000) return null;
  const seconds = Math.round(ms / 1000);
  return seconds < 60
    ? uiText("app.domain.folderIndex.duration.seconds", { seconds })
    : uiText("app.domain.folderIndex.duration.minutesSeconds", {
        minutes: Math.floor(seconds / 60),
        seconds: seconds % 60
      });
}

/** Model start is shown apart, so a cold start never reads as slow understanding. */
function embeddingDuration(d: FolderIndexDurations | undefined): string | null {
  const work = formatDuration(d?.embedding);
  const start = formatDuration(d?.modelLoad);
  if (!start) return work;
  return work
    ? uiText("app.domain.folderIndex.duration.withStart", { work, start })
    : uiText("app.domain.folderIndex.duration.startOnly", { start });
}

function why(reason: FolderIndexProgressWire["reason"], device: string): string | null {
  if (!reason) return null;
  const tail = uiText("app.domain.folderIndex.why.tail", { device });
  if (reason.kind === "ocr") {
    const files = reason.files ?? 0;
    const perPage = typeof reason.secPerPage === "number" ? reason.secPerPage.toFixed(1) : "?";
    return uiText("app.domain.folderIndex.why.withTail", {
      reason: uiText("app.domain.folderIndex.why.ocr", {
        count: files,
        files: formatCount(files),
        pages: formatCount(reason.pages ?? 0),
        perPage
      }),
      tail
    });
  }
  if (reason.kind === "large_files") {
    const files = reason.files ?? 0;
    const mb = Math.floor((reason.bytes ?? 0) / (1024 * 1024));
    return uiText("app.domain.folderIndex.why.withTail", {
      reason: uiText("app.domain.folderIndex.why.largeFiles", {
        count: files,
        files: formatCount(files),
        mb: formatCount(mb)
      }),
      tail
    });
  }
  if (reason.kind === "many_files") {
    return uiText("app.domain.folderIndex.why.withTail", {
      reason: uiText("app.domain.folderIndex.why.manyFiles", {
        files: formatCount(reason.files ?? 0)
      }),
      tail
    });
  }
  return null;
}

function ratio(c: FolderIndexStageCount): number {
  return c.total > 0 ? Math.min(1, c.done / c.total) : 0;
}

/** Swift `FolderIndexProgress.isIndexing`: a pass is running right now. */
export function isFolderIndexing(p: FolderIndexProgressWire): boolean {
  return INDEXING.has(p.stage);
}

/** Swift `FolderIndexProgress.fraction`: share of files read in this pass. */
export function folderIndexFraction(p: FolderIndexProgressWire): number {
  return p.totalFiles > 0
    ? Math.min(1, p.stages.extracting.done / p.totalFiles)
    : p.stage === "ready"
      ? 1
      : 0;
}

function folderIndexBadge(p: FolderIndexProgressWire, percent: number): FolderIndexBadge {
  const isPaused = p.stage === "paused";
  const badge: FolderIndexBadge =
    p.stage === "ready"
      ? p.errors.count > 0
        ? { kind: "warning" }
        : { kind: "ready" }
      : p.stage === "error"
        ? { kind: "warning" }
        : isPaused
          ? { kind: "paused" }
          : { kind: "percent", value: percent };
  return badge;
}

function folderIndexTitles(
  p: FolderIndexProgressWire,
  folderName: string
): [title: string, subtitle: string] {
  const total = p.totalFiles;
  const isPaused = p.stage === "paused";
  const of = uiText("app.domain.folderIndex.of", {
    searchable: formatCount(p.searchableFiles),
    total: formatCount(total)
  });
  const [title, subtitle] =
    p.stage === "ready"
      ? [
          uiText("app.domain.folderIndex.title.ready", { folder: folderName }),
          uiText("app.domain.folderIndex.subtitle.allSearchable", {
            count: total,
            total: formatCount(total)
          })
        ]
      : isPaused
        ? [
            uiText("app.domain.folderIndex.title.paused", { folder: folderName }),
            uiText("app.domain.folderIndex.subtitle.alreadySearchable", { of })
          ]
        : p.stage === "error"
          ? [
              uiText("app.domain.folderIndex.title.error", { folder: folderName }),
              uiText("app.domain.folderIndex.subtitle.searchable", { of })
            ]
          : p.stage === "idle"
            ? [folderName, uiText("app.domain.folderIndex.subtitle.notPrepared")]
            : [
                uiText("app.domain.folderIndex.title.preparing", { folder: folderName }),
                total > 0
                  ? uiText("app.domain.folderIndex.subtitle.alreadySearchable", { of })
                  : uiText("app.domain.folderIndex.subtitle.looking")
              ];
  return [title, subtitle];
}

function folderIndexStageRows(p: FolderIndexProgressWire): FolderIndexStageRow[] {
  const order = ["scanning", "extracting", "embedding"];
  const active = order.indexOf(p.stage);
  // Understanding runs alongside reading: a later stage with progress is active too.
  const state = (index: number, done: boolean, started = false): FolderIndexStageState => {
    if (p.stage === "ready" || done) return "done";
    if (active >= 0)
      return index < active ? "done" : index === active || started ? "active" : "pending";
    return "pending";
  };
  const full = (c: FolderIndexStageCount) => c.total > 0 && c.done >= c.total;
  const stages: FolderIndexStageRow[] = [
    {
      id: "scanning",
      title: uiText("app.domain.folderIndex.stage.scanning"),
      state: state(0, full(p.stages.scanning)),
      countText: uiText("app.domain.folderIndex.count.files", {
        count: p.stages.scanning.done,
        formatted: formatCount(p.stages.scanning.done)
      }),
      durationText: formatDuration(p.durationsMs?.scanning),
      fraction: p.stages.scanning.total > 0 ? 1 : 0
    },
    {
      id: "extracting",
      title: uiText("app.domain.folderIndex.stage.extracting"),
      state: state(1, full(p.stages.extracting)),
      countText: uiText("app.domain.folderIndex.count.of", {
        done: formatCount(p.stages.extracting.done),
        total: formatCount(p.stages.extracting.total)
      }),
      durationText: formatDuration(p.durationsMs?.extracting),
      fraction: ratio(p.stages.extracting)
    }
  ];
  if (p.stages.ocr.total > 0) {
    stages.push({
      id: "ocr",
      title: uiText("app.domain.folderIndex.stage.ocr"),
      state: p.stage === "ready" || full(p.stages.ocr) ? "done" : "active",
      countText: uiText("app.domain.folderIndex.count.pages", {
        count: p.stages.ocr.done,
        formatted: formatCount(p.stages.ocr.done)
      }),
      durationText: formatDuration(p.durationsMs?.ocr),
      fraction: ratio(p.stages.ocr)
    });
  }
  stages.push({
    id: "embedding",
    title: uiText("app.domain.folderIndex.stage.embedding"),
    state: state(2, full(p.stages.embedding), p.stages.embedding.done > 0),
    countText: uiText("app.domain.folderIndex.count.of", {
      done: formatCount(p.stages.embedding.done),
      total: formatCount(p.stages.embedding.total)
    }),
    durationText: embeddingDuration(p.durationsMs),
    fraction: ratio(p.stages.embedding)
  });
  return stages;
}

function fileLine(line: string): { file: string; message: string } {
  const at = line.indexOf(": ");
  return at < 0
    ? { file: "", message: line }
    : { file: line.slice(0, at), message: line.slice(at + 2) };
}

function folderIndexAccessibilityLabel(
  badge: FolderIndexBadge,
  folderName: string,
  errorCount: number
): string {
  const accessibilityLabel =
    badge.kind === "percent"
      ? uiText("app.domain.folderIndex.a11y.percent", { folder: folderName, percent: badge.value })
      : badge.kind === "ready"
        ? uiText("app.domain.folderIndex.a11y.ready", { folder: folderName })
        : badge.kind === "paused"
          ? uiText("app.domain.folderIndex.a11y.paused", { folder: folderName })
          : uiText("app.domain.folderIndex.a11y.errors", {
              folder: folderName,
              count: errorCount
            });
  return accessibilityLabel;
}

export function presentFolderIndex(
  p: FolderIndexProgressWire,
  folderPath: string,
  device = "computer"
): FolderIndexPresentation {
  const folderName = folderPath.split(/[/\\]/).filter(Boolean).pop() ?? folderPath;
  const fraction = folderIndexFraction(p);
  const percent = Math.floor(fraction * 100);
  const isIndexing = isFolderIndexing(p);
  const isPaused = p.stage === "paused";
  const badge = folderIndexBadge(p, percent);
  const [title, subtitle] = folderIndexTitles(p, folderName);
  const errors = p.errors.first.map(fileLine);
  const accessibilityLabel = folderIndexAccessibilityLabel(badge, folderName, p.errors.count);
  return {
    folderName,
    fraction,
    badge,
    title,
    subtitle,
    etaText: isIndexing && p.etaSeconds !== null ? formatEta(p.etaSeconds) : null,
    statusLabel:
      p.stage === "ready"
        ? uiText("app.domain.folderIndex.status.ready")
        : isPaused
          ? uiText("app.domain.folderIndex.status.paused")
          : null,
    notices: p.stage === "idle" ? [] : folderIndexSkipNotices(p.skipped),
    stages: folderIndexStageRows(p),
    currentFile: isIndexing ? p.currentFile : null,
    whyText: why(p.reason, device),
    errors,
    errorCount: p.errors.count,
    partials: (p.partial?.first ?? []).map(fileLine),
    partialCount: p.partial?.count ?? 0,
    canPause: isIndexing || isPaused,
    isPaused,
    accessibilityLabel
  };
}
