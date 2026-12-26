/**
 * A transcript of audio or video as document units: time-addressed sections
 * under a header naming the transcription.
 */

import { formatRefAnchor } from "../../utils/document-ref.js";
import { transcriptLanguageNote, type TranscriptResult } from "./platform-services.js";
import type { DocumentUnit } from "./types.js";

/** Transcript sections of about two minutes, each addressed `t=hh:mm:ss`. */
const TRANSCRIPT_SECTION_SECONDS = 120; // @provenance design

export function transcriptUnits(transcript: TranscriptResult): DocumentUnit[] {
  const units: DocumentUnit[] = [];
  let current: { start: number; lines: string[] } | null = null;
  const flush = () => {
    if (!current) return;
    const ref = formatRefAnchor({ kind: "time", seconds: current.start });
    units.push({
      kind: "section",
      index: units.length + 1,
      title: ref.slice(2),
      ref,
      text: current.lines.join("\n")
    });
    current = null;
  };
  for (const segment of transcript.segments) {
    if (!segment.text.trim()) continue;
    if (current && segment.start - current.start >= TRANSCRIPT_SECTION_SECONDS) flush();
    current ??= { start: Math.floor(segment.start), lines: [] };
    current.lines.push(
      `[${formatRefAnchor({ kind: "time", seconds: segment.start }).slice(2)}] ${segment.text.trim()}`
    );
  }
  flush();
  if (units.length === 0) {
    units.push({
      kind: "section",
      index: 1,
      title: "00:00:00",
      ref: "t=00:00:00",
      text: "(no speech recognized)"
    });
  }
  const head = [
    `[transcript · ${transcript.locale} · ${Math.round(transcript.duration)} s]`,
    transcriptLanguageNote(transcript)
  ].filter(Boolean);
  units[0] = { ...units[0]!, text: `${head.join("\n")}\n${units[0]!.text}` };
  return units;
}
