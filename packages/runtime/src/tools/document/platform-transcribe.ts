/** Transcription of audio / video files: the helper's speech engine first, else bundled whisper.cpp. */

import path from "node:path";

import { noteSuppressedError } from "../../utils/unknown-error.js";
import { reportToolProgress } from "../tool-progress.js";
import { phrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import { getPlatformCapabilities } from "./platform-capabilities.js";
import type { DetectedLanguage } from "./transcribe-whisper.js";
import { callHelper, helperPath, withSlot } from "./platform-helper.js";

/** Long recordings (and a first-time speech model install) take minutes. */
/**
 * Safety cap on one helper transcription (time scales with the recording's length, unknown up front).
 * @provenance cap
 */
const TRANSCRIBE_TIMEOUT_MS = 30 * 60_000;

export const MEDIA_EXTENSIONS = [
  "m4a",
  "mp3",
  "wav",
  "aiff",
  "aif",
  "caf",
  "aac",
  "flac",
  "ogg",
  "mp4",
  "mov",
  "m4v"
] as const;

/** Where the transcription language came from: the caller, whisper's language ID, or the engine's default. */
export type TranscriptLanguageSource = "declared" | "detected" | "system";

export interface TranscriptResult {
  /** The language the engine actually transcribed in. */
  locale: string;
  languageSource?: TranscriptLanguageSource;
  /** whisper's probability for a detected language, 0..1. */
  languageConfidence?: number;
  duration: number;
  segments: Array<{ start: number; end: number; text: string }>;
}

export interface TranscriptionLanguageChoice {
  /** Absent: the speech engine falls back to the system locale. */
  language?: string;
  source: TranscriptLanguageSource;
  confidence?: number;
}

/**
 * A declared language wins; otherwise the recording's own language from
 * whisper's language ID; with neither, the engine's default (system locale)
 * and the transcript says so.
 */
export function chooseTranscriptionLanguage(
  declared: readonly string[] | undefined,
  detected: DetectedLanguage | null
): TranscriptionLanguageChoice {
  const first = declared?.find((language) => language.trim());
  if (first) return { language: first.trim(), source: "declared" };
  if (detected) {
    return { language: detected.language, source: "detected", confidence: detected.probability };
  }
  return { source: "system" };
}

/**
 * `[language · detected · p=0.98]` — the line under the transcript header that
 * says where the language came from, so a wrong guess is visible. The header
 * itself stays `[transcript · <locale> · <n> s]` (`ipc/media-transcript.ts` reads it).
 */
export function transcriptLanguageNote(
  transcript: Pick<TranscriptResult, "languageSource" | "languageConfidence">
): string | null {
  if (!transcript.languageSource) return null;
  const confidence =
    transcript.languageConfidence === undefined
      ? ""
      : ` · p=${transcript.languageConfidence.toFixed(2)}`;
  return `[language · ${transcript.languageSource}${confidence}]`;
}

/**
 * Transcribe an audio or video file on this machine: macOS SpeechAnalyzer via
 * the helper first, whisper.cpp (bundled, `transcribe-whisper.ts`) otherwise or
 * when the helper cannot (e.g. no speech model for the language). Only for
 * explicit reads and the folder transcription the user opted into.
 *
 * SpeechAnalyzer cannot identify a language and needs a locale, so without a
 * declared language whisper's language ID reads the recording first and its
 * answer picks the engine's locale; the result names the language and where it
 * came from.
 */
export async function transcribeMedia(
  filePath: string,
  options: { languages?: string[] } = {}
): Promise<TranscriptResult> {
  const caps = await getPlatformCapabilities();
  reportToolProgress({
    activity: phrase("progress.transcribing", { file: path.basename(filePath) })
  });
  const whisper = await import("./transcribe-whisper.js");
  const detected =
    options.languages?.some((language) => language.trim()) || !whisper.whisperAvailable()
      ? null
      : await whisper.whisperDetectLanguage(filePath).catch((error: unknown) => {
          noteSuppressedError("platform-transcribe.detect-language", error, "probe");
          return null;
        });
  const choice = chooseTranscriptionLanguage(options.languages, detected);
  const tag = (result: TranscriptResult): TranscriptResult => ({
    ...result,
    languageSource: choice.source,
    ...(choice.confidence === undefined ? {} : { languageConfidence: choice.confidence })
  });
  if (caps.transcribe.available && helperPath()) {
    try {
      return tag(
        await withSlot(() =>
          callHelper<TranscriptResult>(
            "transcribe",
            {
              path: filePath,
              ...(choice.language ? { locale: choice.language } : {}),
              allowDownload: true
            },
            TRANSCRIBE_TIMEOUT_MS
          )
        )
      );
    } catch (error) {
      if (!whisper.whisperAvailable()) throw error;
      console.warn(
        `[platform-services] helper transcription failed, using whisper.cpp: ${String(error)}`
      );
    }
  }
  if (!whisper.whisperAvailable()) {
    throw new Error(
      `"${path.basename(filePath)}" is audio/video and cannot be transcribed here (${caps.transcribe.reason ?? "no speech engine"}).`
    );
  }
  return tag(
    await withSlot(() =>
      whisper.whisperTranscribe(filePath, choice.language ? [choice.language] : [])
    )
  );
}
