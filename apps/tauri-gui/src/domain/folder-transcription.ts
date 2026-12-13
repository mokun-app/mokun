/**
 * Folder-wide transcription of the working folder's recordings —
 * tolerant reader of the runtime's
 * `getFolderTranscriptionPlan` result and the copy the opt-in shows (same
 * wording as the Mac `FolderTranscriptionModel`). The runtime owns every
 * number; this client never estimates.
 */
import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

export interface FolderTranscriptionPlanView {
  folder: string;
  enabled: boolean;
  available: boolean;
  engine: string | null;
  reason: string | null;
  files: number;
  sizeBytes: number;
  durationSeconds: number;
  durationExact: boolean;
  estimatedSeconds: number;
  examples: string[];
  truncated: boolean;
}

/** The chip's port: the plan, and the opt-in switch (true when the runtime accepted it). */
export interface FolderTranscriptionPort {
  load: () => Promise<FolderTranscriptionPlanView | null>;
  setEnabled: (enabled: boolean) => Promise<boolean>;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

/** `{ success, plan }` → the plan, or null (no working folder / malformed). */
export function readFolderTranscriptionPlan(result: unknown): FolderTranscriptionPlanView | null {
  const plan = isRecord(result) ? result.plan : null;
  if (!isRecord(plan) || typeof plan.folder !== "string" || typeof plan.enabled !== "boolean")
    return null;
  return {
    folder: plan.folder,
    enabled: plan.enabled,
    available: plan.available === true,
    engine: typeof plan.engine === "string" ? plan.engine : null,
    reason: typeof plan.reason === "string" && plan.reason ? plan.reason : null,
    files: count(plan.files),
    sizeBytes: count(plan.sizeBytes),
    durationSeconds: count(plan.durationSeconds),
    durationExact: plan.durationExact !== false,
    estimatedSeconds: count(plan.estimatedSeconds),
    examples: Array.isArray(plan.examples)
      ? plan.examples.filter((e): e is string => typeof e === "string")
      : [],
    truncated: plan.truncated === true
  };
}

/** "1 h 12 min", "4 min", "under a minute" */
export function transcriptionDurationText(seconds: number): string {
  if (seconds < 60) return uiText("app.domain.transcription.underMinute");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return uiText("app.domain.transcription.minutes", { minutes });
  const rest = minutes % 60;
  return rest === 0
    ? uiText("app.domain.transcription.hours", { hours: Math.floor(minutes / 60) })
    : uiText("app.domain.transcription.hoursMinutes", {
        hours: Math.floor(minutes / 60),
        minutes: rest
      });
}

export function showsFolderTranscription(plan: FolderTranscriptionPlanView | null): boolean {
  return plan !== null && (plan.files > 0 || plan.enabled);
}

/** "3 recordings · 1 h 12 min" */
export function folderTranscriptionSummary(plan: FolderTranscriptionPlanView): string {
  const files = uiText(
    plan.truncated
      ? "app.domain.transcription.recordingsMore"
      : "app.domain.transcription.recordings",
    {
      count: plan.files
    }
  );
  if (plan.durationSeconds <= 0) return files;
  const duration = transcriptionDurationText(plan.durationSeconds);
  return plan.durationExact
    ? uiText("app.domain.transcription.summary", { files, duration })
    : uiText("app.domain.transcription.summaryAbout", { files, duration });
}

export function folderTranscriptionStateLine(plan: FolderTranscriptionPlanView): string {
  if (plan.enabled) return uiText("app.domain.transcription.stateOn");
  if (!plan.available)
    return uiText("app.domain.transcription.stateUnavailable", {
      reason: plan.reason ?? uiText("app.domain.transcription.unavailable")
    });
  return uiText("app.domain.transcription.stateOff");
}

/** The confirmation: what it costs and what it touches. */
export function folderTranscriptionConfirmMessage(plan: FolderTranscriptionPlanView): string {
  const time =
    plan.estimatedSeconds < 60
      ? uiText("app.domain.transcription.lessThanMinute")
      : uiText("app.domain.transcription.about", {
          duration: transcriptionDurationText(plan.estimatedSeconds)
        });
  return uiText("app.domain.transcription.confirm", {
    summary: folderTranscriptionSummary(plan),
    time
  });
}
