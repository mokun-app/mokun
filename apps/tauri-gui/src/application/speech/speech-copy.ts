/** The sentences of read-aloud and talk mode's failures, notices and unavailable states (`speech` catalog). */

import { uiText } from "../../i18n/ui-text.js";
import type { ReadAloudFailure } from "./read-aloud-controller.js";
import type { MicrophoneFailure } from "./mic-capture.js";
import type { DictationAvailability, DictationFailure } from "./dictation-types.js";
import type { TalkEndNotice } from "./talk-stream-policy.js";
import type { TalkAvailability, TalkFailure, TalkNotice } from "./talk-types.js";

export function microphoneText(reason: MicrophoneFailure): string {
  switch (reason) {
    case "permission-denied":
      return uiText("speech.failure.microphoneDenied");
    case "no-microphone":
      return uiText("speech.failure.noMicrophone");
    case "not-readable":
      return uiText("speech.failure.microphoneBusy");
    case "unsupported":
      return uiText("speech.failure.captureUnsupported");
    case "timeout":
      return uiText("speech.failure.captureTimeout");
    case "start-failed":
      return uiText("speech.failure.startFailed");
  }
}

function endedText(notice: TalkEndNotice): string {
  switch (notice) {
    case "idle":
      return uiText("speech.failure.endedIdle");
    case "overflow":
      return uiText("speech.failure.endedOverflow");
    case "unavailable":
      return uiText("speech.failure.speechUnavailable");
    case "unexpected":
      return uiText("speech.failure.endedUnexpected");
  }
}

/** Why the last talk session did not start or ended, for the composer's note. */
export function talkFailureText(failure: TalkFailure): string {
  switch (failure.kind) {
    case "microphone":
      return microphoneText(failure.reason);
    case "speech-unavailable":
      return uiText("speech.failure.speechUnavailable");
    case "recognition-unavailable":
      return uiText("speech.failure.recognitionUnavailable");
    case "too-many-streams":
      return uiText("speech.failure.tooManyStreams");
    case "no-chat":
      return uiText("speech.failure.noChat");
    case "start-failed":
      return failure.message.trim() === "" ? uiText("speech.failure.startFailed") : failure.message;
    case "connection-lost":
      return uiText("speech.failure.connectionLost");
    case "ended":
      return endedText(failure.notice);
  }
}

/** A line shown beside the status while a session runs. */
export function talkNoticeText(notice: TalkNotice): string {
  return notice.kind === "half-duplex"
    ? uiText("speech.notice.halfDuplex")
    : notice.message.trim() === ""
      ? uiText("speech.failure.startFailed")
      : notice.message;
}

/** Why the "Speak" button is disabled; null when it is not. */
export function talkAvailabilityText(availability: TalkAvailability): string | null {
  if (availability.kind !== "unavailable") return null;
  switch (availability.reason) {
    case "no-native-shell":
      return uiText("speech.availability.noNativeShell");
    case "no-connection":
      return uiText("speech.availability.noConnection");
    case "status-failed":
      return uiText("speech.availability.statusFailed");
    case "no-voices":
      return uiText("speech.availability.noVoices");
    case "no-recognition":
      return uiText("speech.failure.recognitionUnavailable");
    case "no-capture":
      return uiText("speech.failure.captureUnsupported");
  }
}

export function readAloudFailureText(failure: ReadAloudFailure): string {
  switch (failure.kind) {
    case "unavailable":
      return uiText("speech.failure.speechUnavailable");
    case "too-many-streams":
      return uiText("speech.failure.tooManyStreams");
    case "connection-lost":
      return uiText("speech.failure.connectionLost");
    case "failed":
      return failure.message.trim() === ""
        ? uiText("speech.failure.readAloudFailed")
        : failure.message;
  }
}

/** Why the last dictation produced no text, for the composer's note. */
export function dictationFailureText(failure: DictationFailure): string {
  switch (failure.kind) {
    case "microphone":
      return failure.reason === "start-failed"
        ? uiText("speech.dictation.failed")
        : microphoneText(failure.reason);
    case "unavailable":
      return uiText("speech.failure.recognitionUnavailable");
    case "no-chat":
      return uiText("speech.availability.noConnection");
    case "no-speech":
      return uiText("speech.dictation.noSpeech");
    case "failed":
      return uiText("speech.dictation.failed");
  }
}

/** Why the dictation button is disabled; null when it is not. */
export function dictationAvailabilityText(availability: DictationAvailability): string | null {
  if (availability.kind !== "unavailable") return null;
  switch (availability.reason) {
    case "no-native-shell":
    case "no-connection":
    case "status-failed":
      return uiText("speech.availability.noConnection");
    case "no-recognition":
      return uiText("speech.failure.recognitionUnavailable");
    case "no-capture":
      return uiText("speech.failure.captureUnsupported");
  }
}
