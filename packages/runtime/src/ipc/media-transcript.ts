/**
 * `readMediaTranscript`: the transcript of a recording for the Canvas's media
 * view, read from the document cache only (`peekDocumentArtifact`) — opening
 * a recording never starts a transcription. A transcript exists once the
 * model read the file or the folder was opted in (`media-transcription.ts`);
 * otherwise the answer says why there is none.
 */

import { peekDocumentArtifact } from "../tools/document/artifact-cache.js";
import {
  isMediaPath,
  mediaTranscriptionEnabledFor
} from "../tools/document/media-transcription.js";
import { parseRefAnchor } from "../utils/document-ref.js";
import { resolvePreviewTarget } from "./document-preview.js";

export interface MediaTranscriptLine {
  /** Start of the spoken line, in seconds from the beginning. */
  seconds: number;
  text: string;
}

export interface MediaTranscriptResult {
  success: boolean;
  /** False: no transcript in the cache (nothing was started). */
  available?: boolean;
  /** The folder is opted in — its recordings transcribe in the background. */
  folderTranscriptionOn?: boolean;
  locale?: string;
  lines?: MediaTranscriptLine[];
  error?: string;
}

/** `[00:01:23] text` — the line format `extract-artifact.ts` writes. */
const LINE = /^\[(\d{2}:\d{2}:\d{2})\]\s+(.*)$/;
/** `[transcript · de-DE · 28 s]` — the head of the first section. */
const HEADER = /^\[transcript · ([^·\]]+) · \d+ s\]$/;

export async function readMediaTranscript(
  workspaceRoot: string,
  requested: string,
  roots: readonly string[]
): Promise<MediaTranscriptResult> {
  const resolved = resolvePreviewTarget(workspaceRoot, requested, roots);
  if (!resolved.ok) return { success: false, error: resolved.error };
  if (!isMediaPath(resolved.target)) {
    return { success: false, error: "This file is not a recording." };
  }
  const folderTranscriptionOn = mediaTranscriptionEnabledFor(resolved.target);
  const artifact = await peekDocumentArtifact(resolved.target);
  if (!artifact) return { success: true, available: false, folderTranscriptionOn };
  let locale: string | undefined;
  const lines: MediaTranscriptLine[] = [];
  for (const unit of artifact.units) {
    for (const raw of unit.text.split("\n")) {
      const header = HEADER.exec(raw.trim());
      if (header) {
        locale = header[1]!.trim();
        continue;
      }
      const match = LINE.exec(raw.trim());
      const anchor = match ? parseRefAnchor(`t=${match[1]}`) : null;
      if (match && anchor?.kind === "time")
        lines.push({ seconds: anchor.seconds, text: match[2]! });
    }
  }
  return {
    success: true,
    available: true,
    folderTranscriptionOn,
    ...(locale ? { locale } : {}),
    lines
  };
}
