/**
 * The speech plane's two HTTP routes. `GET /api/speech/stream/<streamId>` is the
 * chunked body of a stream (framing in `speech/speech-wire.ts`);
 * `POST /api/speech/talk/<sessionId>/audio` takes microphone PCM from a client
 * that cannot recognize speech itself (little-endian signed 16-bit, mono,
 * 16 kHz, 100–300 ms per request) and answers `{ accepted }`. `POST /api/speech/dictate`
 * takes one whole recording in the same format and answers `{ text, locale? }`.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { MAX_DICTATION_BYTES } from "../speech/dictation.js";
import type { SpeechHost } from "../speech/speech-host.js";
import { SPEECH_STREAM_CONTENT_TYPE } from "../speech/speech-wire.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { answerJson } from "./ipc-crash-boundary.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";

const SPEECH_STREAM_PATH_PREFIX = "/api/speech/stream/";

/**
 * Largest microphone upload one request may carry (about 2 s of 16 kHz s16le);
 * clients send 100–300 ms.
 * @provenance cap
 */
export const MAX_AUDIO_REQUEST_BYTES = 64 * 1024;

export function serveSpeechStream(
  host: SpeechHost | undefined,
  pathname: string,
  res: ServerResponse
): void {
  const stream = host?.streams.get(pathname.slice(SPEECH_STREAM_PATH_PREFIX.length));
  if (!stream) return answerJson(res, 404, { error: "Unknown speech stream" });
  if (stream.hasConsumer) return answerJson(res, 409, { error: "Speech stream already open" });
  res.writeHead(200, {
    "Content-Type": SPEECH_STREAM_CONTENT_TYPE,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  const attached = stream.attach({
    write: (bytes) => res.write(bytes),
    end: () => res.end(),
    onDrain: (listener) => res.on("drain", listener)
  });
  if (!attached) {
    res.end();
    return;
  }
  res.on("close", () => stream.detach());
}

function readLimited(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > limit) {
        chunks.length = 0;
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("close", () => resolve(null));
  });
}

export async function receiveTalkAudio(
  host: SpeechHost | undefined,
  tier: IpcClientAuthTier,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<void> {
  const match = /^\/api\/speech\/talk\/([^/]+)\/audio$/.exec(pathname);
  if (!match) return answerJson(res, 404, { error: "Not found" });
  // A phone recognizes on its own device; the microphone route is for local clients.
  if (tier === "companion") return answerJson(res, 403, { error: "Not allowed for this client" });
  const pcm = await readLimited(req, MAX_AUDIO_REQUEST_BYTES);
  if (pcm === null) {
    // The rest of the body is never read: answer, then drop the connection.
    res.setHeader("Connection", "close");
    res.once("finish", () => req.destroy());
    return answerJson(res, 413, { error: "Audio request too large" });
  }
  const outcome = (await host?.feedAudio(match[1] as string, pcm)) ?? {
    accepted: false,
    reason: "speech is not available"
  };
  answerJson(res, outcome.accepted ? 200 : 409, outcome);
}

/** A dictation refused with 409 or failed with 500 answers `{ error: <code> }`: the client maps the code. */
export async function receiveDictation(
  host: SpeechHost | undefined,
  tier: IpcClientAuthTier,
  termsAccepted: boolean,
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  if (tier === "companion") return answerJson(res, 403, { error: "Not allowed for this client" });
  const pcm = await readLimited(req, MAX_DICTATION_BYTES);
  if (pcm === null) {
    res.setHeader("Connection", "close");
    res.once("finish", () => req.destroy());
    return answerJson(res, 413, { error: "Recording too long" });
  }
  if (!host?.dictationAvailable())
    return answerJson(res, 409, { error: "recognition_unavailable" });
  if (!termsAccepted) return answerJson(res, 409, { error: "terms_required" });
  if (pcm.length === 0 || pcm.length % 2 !== 0) {
    return answerJson(res, 400, { error: "Audio must be whole 16-bit samples" });
  }
  try {
    answerJson(res, 200, await host.dictate(pcm));
  } catch (error) {
    noteSuppressedError("speech-route.dictate", error, "best-effort");
    answerJson(res, 500, { error: "transcription_failed" });
  }
}
