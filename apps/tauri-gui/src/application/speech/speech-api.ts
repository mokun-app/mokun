/**
 * The speech plane's runtime methods (`packages/runtime/src/ipc/protocol/speech.ts`) as typed
 * calls over an executor — `ChatStore.executeRaw`, which is `RuntimeClient.execute` underneath
 * (the same shape `agents-api.ts` uses). A failed call is a value, never a throw. The talk
 * calls and `speechSynthesize` are session-scoped: the caller names the chat (`sessionId`), so
 * a focus change cannot route a call into another chat (`ipc-action-request.ts`).
 */

import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { isRecord } from "../../domain/is-record.js";
import {
  readOpenedStream,
  readSpeechRefusal,
  readSpeechStatus,
  type SpeechRefusal,
  type SpeechStatus
} from "../../domain/speech.js";

export type SpeechExecutor = (
  method: string,
  params?: unknown,
  options?: { sessionId?: string }
) => Promise<ExecuteOutcome>;

/** `refusal`: the runtime said no with a code; absent = the call itself failed (`message`). */
export type SpeechResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string; refusal?: SpeechRefusal };

/** What `talkSubmit` did with the turn. */
export interface TalkSubmitOutcome {
  /** A run is still generating: the turn is spoken once that run's follow-up starts. */
  queued: boolean;
}

export interface SpeechApi {
  status(locale?: string): Promise<SpeechResult<SpeechStatus>>;
  /** The user accepted the terms of `version` (the runtime's current one). */
  acceptTerms(version: number): Promise<SpeechResult<null>>;
  /** `voiceId: null` = the automatic voice; every other setting stays as stored. */
  setPreferences(input: { voiceId?: string | null; speed: number }): Promise<SpeechResult<null>>;
  /** Reads one message aloud on a new stream (`output: "audio"`); `sessionId` = the chat it is in. */
  synthesize(input: {
    sessionId: string;
    text: string;
    messageId?: string;
    lang?: string;
    voiceId?: string;
  }): Promise<SpeechResult<{ streamId: string }>>;
  cancel(streamId: string): Promise<SpeechResult<null>>;
  /** Talk mode on for the chat; the stream carries the spoken answers. */
  talkStart(input: {
    sessionId: string;
    locale: string;
  }): Promise<SpeechResult<{ streamId: string }>>;
  talkStop(sessionId: string): Promise<SpeechResult<null>>;
  /** The user's turn as text; a retry with the same `clientMessageId` is admitted once. */
  talkSubmit(input: {
    sessionId: string;
    text: string;
    locale: string;
    clientMessageId: string;
  }): Promise<SpeechResult<TalkSubmitOutcome>>;
  /** The client played this chunk to its end. */
  talkPlayback(sessionId: string, chunkId: string): Promise<SpeechResult<null>>;
  /** Barge-in: stop speaking, stop the run, cut the transcript to what was heard. */
  talkInterrupt(sessionId: string): Promise<SpeechResult<null>>;
}

function failed(outcome: ExecuteOutcome): { ok: false; message: string } | null {
  if (outcome.kind === "ok") return null;
  return { ok: false, message: outcome.message };
}

/** The refusal, or a plain failure when a `success: false` answer carries no known code. */
function refused(result: unknown): { ok: false; message: string; refusal?: SpeechRefusal } | null {
  if (!isRecord(result) || result.success !== false) return null;
  const refusal = readSpeechRefusal(result);
  // `talkSubmit` explains a refusal as `reason`, the others as `error`.
  const explained = typeof result.error === "string" ? result.error : result.reason;
  const message = typeof explained === "string" ? explained : "";
  return refusal ? { ok: false, message, refusal } : { ok: false, message };
}

async function call<T>(
  execute: SpeechExecutor,
  method: string,
  params: unknown,
  options: { sessionId?: string } | undefined,
  read: (result: unknown) => T | null
): Promise<SpeechResult<T>> {
  const outcome = await execute(method, params, options);
  const failure = failed(outcome);
  if (failure) return failure;
  const result = outcome.kind === "ok" ? outcome.result : undefined;
  const refusal = refused(result);
  if (refusal) return refusal;
  const value = read(result);
  return value === null
    ? { ok: false, message: `${method}: unexpected answer` }
    : { ok: true, value };
}

/** `read` for a call whose answer is only `{ success: true }`: null reads as "unexpected". */
function plain(result: unknown): { done: true } | null {
  return isRecord(result) && result.success === true ? { done: true } : null;
}

export function createSpeechApi(execute: SpeechExecutor): SpeechApi {
  const done = async (
    method: string,
    params: unknown,
    sessionId?: string
  ): Promise<SpeechResult<null>> => {
    const result = await call(
      execute,
      method,
      params,
      sessionId ? { sessionId } : undefined,
      plain
    );
    return result.ok ? { ok: true, value: null } : result;
  };
  return {
    status: (locale) =>
      call(execute, "speechStatus", locale ? { locale } : undefined, undefined, readSpeechStatus),
    acceptTerms: (version) => done("speechAcceptTerms", { version }),
    setPreferences: ({ voiceId, speed }) =>
      done("speechSetPreferences", { speed, ...(voiceId === undefined ? {} : { voiceId }) }),
    synthesize: ({ sessionId, text, messageId, lang, voiceId }) =>
      call(
        execute,
        "speechSynthesize",
        {
          text,
          output: "audio",
          ...(messageId ? { messageId } : {}),
          ...(lang ? { lang } : {}),
          ...(voiceId ? { voiceId } : {})
        },
        { sessionId },
        (result) => {
          const streamId = readOpenedStream(result);
          return streamId === null ? null : { streamId };
        }
      ),
    cancel: (streamId) => done("speechCancel", { streamId }),
    talkStart: ({ sessionId, locale }) =>
      call(execute, "talkStart", { locale, output: "audio" }, { sessionId }, (result) => {
        const streamId = readOpenedStream(result);
        return streamId === null ? null : { streamId };
      }),
    talkStop: (sessionId) => done("talkStop", undefined, sessionId),
    talkSubmit: ({ sessionId, text, locale, clientMessageId }) =>
      call(execute, "talkSubmit", { text, locale, clientMessageId }, { sessionId }, (result) =>
        isRecord(result) ? { queued: result.queued === true } : null
      ),
    talkPlayback: (sessionId, chunkId) => done("talkPlayback", { chunkId }, sessionId),
    talkInterrupt: (sessionId) => done("talkInterrupt", undefined, sessionId)
  };
}
