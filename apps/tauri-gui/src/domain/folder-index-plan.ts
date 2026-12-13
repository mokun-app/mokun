/**
 * What indexing a folder would cost — tolerant reader of the runtime's
 * `getFolderIndexPlan` result and the fail-open loader behind the pre-add
 * confirmation. The runtime owns every number; this client never walks or
 * estimates.
 */

import { uiText } from "../i18n/ui-text.js";
import { transcriptionDurationText } from "./folder-transcription.js";
import {
  folderIndexSkipNotices,
  formatCount,
  formatDataSize
} from "./folder-index-presentation.js";
import { isRecord } from "./is-record.js";

export interface FolderIndexPlan {
  path: string;
  /** Files that would be indexed (after the cap). */
  files: number;
  sizeBytes: number;
  /** More admissible files than `maxFiles`. */
  truncated: boolean;
  maxFiles: number;
  /** Online-only placeholders: skipped, never downloaded. */
  cloudOnlyFiles: number;
  cloudOnlyBytes: number;
  /** The path lies in a cloud-sync location. */
  cloudFolder: boolean;
  /** Rough first-index wall time; null = cannot estimate. */
  estimatedSeconds: number | null;
  /** Rough on-disk index growth. */
  estimatedIndexBytes: number;
  /** Rows under this path already in the index. */
  alreadyIndexedFiles: number;
}

/**
 * How long the confirmation waits for the plan before it shows without numbers.
 * @provenance design
 */
export const FOLDER_INDEX_PLAN_TIMEOUT_MS = 5000;

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;

/** `FolderIndexPlan | { error }` → the plan, or null (error / malformed). */
export function readFolderIndexPlan(result: unknown): FolderIndexPlan | null {
  if (!isRecord(result) || typeof result.error === "string" || typeof result.files !== "number") {
    return null;
  }
  return {
    path: typeof result.path === "string" ? result.path : "",
    files: count(result.files),
    sizeBytes: count(result.sizeBytes),
    truncated: result.truncated === true,
    maxFiles: count(result.maxFiles),
    cloudOnlyFiles: count(result.cloudOnlyFiles),
    cloudOnlyBytes: count(result.cloudOnlyBytes),
    cloudFolder: result.cloudFolder === true,
    estimatedSeconds:
      typeof result.estimatedSeconds === "number" &&
      Number.isFinite(result.estimatedSeconds) &&
      result.estimatedSeconds >= 0
        ? result.estimatedSeconds
        : null,
    estimatedIndexBytes: count(result.estimatedIndexBytes),
    alreadyIndexedFiles: count(result.alreadyIndexedFiles)
  };
}

/**
 * The plan, or null when the call fails, answers with an error or takes
 * longer than `timeoutMs`: adding a folder is never blocked by the estimate.
 */
export async function loadFolderIndexPlan(
  load: () => Promise<unknown>,
  timeoutMs: number = FOLDER_INDEX_PLAN_TIMEOUT_MS
): Promise<FolderIndexPlan | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    return readFolderIndexPlan(await Promise.race([load(), timeout]));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The confirmation's data: still measuring, measured, or not measurable (fail open). */
export type FolderIndexPlanState =
  | { phase: "loading" }
  | { phase: "ready"; plan: FolderIndexPlan }
  | { phase: "unavailable" };

export interface FolderIndexPlanPresentation {
  title: string;
  intro: string;
  /** Measured facts, one per line; the state line while measuring or without numbers. */
  facts: string[];
  /** Hints under the facts: cloud-only files, the file cap, rows already indexed. */
  notes: string[];
  confirmLabel: string;
}

function planFacts(plan: FolderIndexPlan): string[] {
  if (plan.files <= 0) return [uiText("app.domain.folderIndexPlan.empty")];
  const facts: string[] = [
    uiText("app.domain.folderIndexPlan.filesSize", {
      files: uiText("app.domain.folderIndex.count.files", {
        count: plan.files,
        formatted: formatCount(plan.files)
      }),
      size: formatDataSize(plan.sizeBytes)
    })
  ];
  if (plan.estimatedSeconds !== null) {
    facts.push(
      uiText("app.domain.folderIndexPlan.duration", {
        duration: transcriptionDurationText(plan.estimatedSeconds)
      })
    );
  }
  if (plan.estimatedIndexBytes > 0) {
    facts.push(
      uiText("app.domain.folderIndexPlan.indexSize", {
        size: formatDataSize(plan.estimatedIndexBytes)
      })
    );
  }
  return facts;
}

function planNotes(plan: FolderIndexPlan): string[] {
  const notes = folderIndexSkipNotices({
    cloudOnlyFiles: plan.cloudOnlyFiles,
    cloudOnlyBytes: plan.cloudOnlyBytes,
    limitReached: plan.truncated,
    maxFiles: plan.maxFiles
  });
  // A cloud folder whose files are all local needs only the general hint.
  if (plan.cloudFolder && plan.cloudOnlyFiles <= 0) {
    notes.unshift(uiText("app.domain.folderIndexPlan.cloudFolder"));
  }
  if (plan.alreadyIndexedFiles > 0) {
    notes.push(
      uiText("app.domain.folderIndexPlan.alreadyIndexed", {
        count: plan.alreadyIndexedFiles,
        formatted: formatCount(plan.alreadyIndexedFiles)
      })
    );
  }
  return notes;
}

export function presentFolderIndexPlan(
  state: FolderIndexPlanState,
  folderName: string
): FolderIndexPlanPresentation {
  const base = {
    title: uiText("app.domain.folderIndexPlan.title", { folder: folderName }),
    intro: uiText("app.domain.folderIndexPlan.intro"),
    confirmLabel: uiText("app.domain.folderIndexPlan.confirm")
  };
  switch (state.phase) {
    case "loading":
      return { ...base, facts: [uiText("app.domain.folderIndexPlan.measuring")], notes: [] };
    case "unavailable":
      return { ...base, facts: [uiText("app.domain.folderIndexPlan.unavailable")], notes: [] };
    case "ready":
      return { ...base, facts: planFacts(state.plan), notes: planNotes(state.plan) };
  }
}
