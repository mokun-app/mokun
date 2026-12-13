import type { SpeechVoiceInfo } from "../../speech/speech-voices.js";
import type { SpeechTermsWire } from "../../speech/speech-terms.js";
import type { SpeechOutputMode } from "../../speech/speech-playback-queue.js";

/** Why a speech call was refused; `terms_required` until `speechAcceptTerms` ran for the current version. */
export type SpeechRefusalCode =
  | "terms_required"
  | "too_many_streams"
  | "unavailable"
  | "no_talk_session"
  | "version_mismatch"
  | "invalid";

export type SpeechRefused = { success: false; code: SpeechRefusalCode; error: string };

export interface IpcSpeechMethods {
  // Read-aloud and talk mode (`speech/`). Audio and chunk frames travel on the stream route
  // (`GET /api/speech/stream/<streamId>`, framing in `speech/speech-wire.ts`); these calls
  // start, steer and stop what flows there. The talk calls act on ONE chat (session-scoped).
  /** What the speech plane can do here, and the terms in the caller's language. */
  speechStatus: {
    params: { locale?: string } | undefined;
    result: {
      success: true;
      engines: Record<"supertonic" | "kokoro-zh", { available: boolean }>;
      /** The runtime can recognize speech itself (`POST /api/speech/talk/<sessionId>/audio`). */
      recognition: { available: boolean };
      /** `POST /api/speech/dictate` can transcribe a recording (whisper is installed). */
      dictation: { available: boolean };
      voices: SpeechVoiceInfo[];
      terms: SpeechTermsWire;
      settings: { voiceId: string | null; speed: number };
    };
  };
  /** The user accepted the terms of `version` (the runtime's current one). */
  speechAcceptTerms: {
    params: { version: number };
    result: { success: true; version: number } | SpeechRefused;
  };
  /** The speaking pace and, when given, the voice (`null` = back to the automatic voice); every other setting stays as stored. */
  speechSetPreferences: {
    params: { voiceId?: string | null; speed: number };
    result: { success: true } | SpeechRefused;
  };
  /**
   * Read one message aloud: its speakable text on a new stream; `output: "text"` streams the
   * chunks for a client that speaks them itself. Session-scoped: the envelope `sessionId` is the
   * chat the message is in (the stream cap and closing the chat act on it).
   */
  speechSynthesize: {
    params: {
      text: string;
      messageId?: string;
      lang?: string;
      voiceId?: string;
      output?: SpeechOutputMode;
    };
    result: { success: true; streamId: string } | SpeechRefused;
  };
  speechCancel: {
    params: { streamId: string };
    result: { success: boolean };
  };
  /** Talk mode on for this chat; `output: "text"` has the client speak the chunks itself. */
  talkStart: {
    params: { locale: string; output: SpeechOutputMode };
    result: { success: true; streamId: string } | SpeechRefused;
  };
  talkStop: { params: undefined; result: { success: boolean } };
  /**
   * The user's final turn as text (the client recognized it): sent like a composer message,
   * refused with `invalid` past a talk turn's length. `queued` = a run is still generating:
   * the turn is spoken once that run's follow-up starts. A retry with the same
   * `clientMessageId` is admitted once.
   */
  talkSubmit: {
    params: { text: string; locale: string; clientMessageId?: string };
    result: { success: boolean; queued?: boolean; reason?: string; code?: SpeechRefusalCode };
  };
  /** The client played this chunk to its end (`chunkId` of an `audio` / `chunk` frame). */
  talkPlayback: { params: { chunkId: string }; result: { success: boolean } };
  /** Barge-in: stop speaking, stop the run, cut the transcript to what was heard. */
  talkInterrupt: { params: undefined; result: { success: boolean } };
}
