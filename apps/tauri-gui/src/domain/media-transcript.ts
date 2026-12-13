/**
 * Canvas media view data — Swift `MediaTranscript` / `CanvasMediaView`. The
 * runtime reads a recording's transcript from the document cache only
 * (`readMediaTranscript`); opening a recording never starts a transcription.
 */

import { uiText } from "../i18n/ui-text.js";

export interface TranscriptLine {
  seconds: number;
  text: string;
}

export type MediaTranscriptView =
  | { kind: "transcript"; locale: string | null; lines: TranscriptLine[] }
  | { kind: "missing"; folderTranscriptionOn: boolean }
  | { kind: "error"; message: string };

export function readMediaTranscriptResult(value: unknown): MediaTranscriptView {
  if (!value || typeof value !== "object")
    return { kind: "error", message: uiText("app.domain.media.noTranscript") };
  const record = value as Record<string, unknown>;
  if (record.success !== true) {
    return {
      kind: "error",
      message:
        typeof record.error === "string" ? record.error : uiText("app.domain.media.noTranscript")
    };
  }
  if (record.available !== true) {
    return { kind: "missing", folderTranscriptionOn: record.folderTranscriptionOn === true };
  }
  const lines = Array.isArray(record.lines)
    ? record.lines.flatMap((entry): TranscriptLine[] => {
        if (!entry || typeof entry !== "object") return [];
        const line = entry as Record<string, unknown>;
        return typeof line.seconds === "number" && typeof line.text === "string"
          ? [{ seconds: line.seconds, text: line.text }]
          : [];
      })
    : [];
  return {
    kind: "transcript",
    locale: typeof record.locale === "string" ? record.locale : null,
    lines
  };
}

/** 83 → "01:23", 3725 → "1:02:05". */
export function transcriptTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = total % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${pad(minutes)}:${pad(rest)}`;
}

/** Why there is no transcript, and how one comes about — nothing is started here. */
export function missingTranscriptText(folderTranscriptionOn: boolean): string {
  return folderTranscriptionOn
    ? uiText("app.domain.media.missingOn")
    : uiText("app.domain.media.missingOff");
}
