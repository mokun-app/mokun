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
