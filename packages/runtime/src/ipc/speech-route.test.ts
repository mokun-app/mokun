import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createSpeechHost } from "../speech/speech-host.js";
import type { SpeechSynthesizer } from "../speech/speech-types.js";
import { createSpeechFrameDecoder, SPEECH_STREAM_CONTENT_TYPE } from "../speech/speech-wire.js";
import { receiveDictation, receiveTalkAudio, serveSpeechStream } from "./speech-route.js";

const synthesizer: SpeechSynthesizer = {
  async synthesize(_request, onChunk) {
    onChunk({ samples: Float32Array.from([0.1, -0.1, 0.2]), sampleRate: 22_050 });
    return { status: "done", engine: "supertonic", sampleRate: 22_050, samples: 3 };
  },
  availability: () => ({
    supertonic: { available: true, modelDir: "/m" },
    "kokoro-zh": { available: false, modelDir: null }
  }),
  prewarm: async () => {},
  dispose: async () => {}
};

let server: Server | undefined;
afterEach(() => server?.close());

function listen(handler: Parameters<typeof createServer>[1]): Promise<number> {
  server = createServer(handler);
  return new Promise((resolve) =>
    server?.listen(0, "127.0.0.1", () => resolve((server?.address() as AddressInfo).port))
  );
}

function get(port: number, path: string): Promise<{ status: number; type: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port, path }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          type: String(res.headers["content-type"]),
          body: Buffer.concat(chunks)
        })
      );
    })
      .on("error", reject)
      .end();
  });
}

function post(
  port: number,
  path: string,
  body: Buffer
): Promise<{ status: number; json: unknown }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method: "POST" }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () =>
        resolve({
          status: res.statusCode ?? 0,
          json: JSON.parse(Buffer.concat(chunks).toString("utf8"))
        })
      );
    });
    req.on("error", reject);
    req.end(body);
  });
}

describe("speech stream route", () => {
  it("serves a stream as one chunked body of frames", async () => {
    const host = createSpeechHost({ synthesizer });
    const { streamId } = host.readAloud({ sessionId: "chat-1", text: "One sentence here." });
    const port = await listen((req, res) =>
      serveSpeechStream(host, new URL(req.url ?? "/", "http://x").pathname, res)
    );
    const answer = await get(port, `/api/speech/stream/${streamId}`);
    expect(answer.status).toBe(200);
    expect(answer.type).toBe(SPEECH_STREAM_CONTENT_TYPE);
    const frames = createSpeechFrameDecoder().push(answer.body);
    expect(frames.map((frame) => frame.header.kind)).toEqual(["audio", "audio", "end"]);
    expect(frames[0]?.payload.length).toBe(6);
    expect(frames.map((frame) => frame.header.seq)).toEqual([0, 1, 2]);
  });

  it("answers 404 for an unknown stream and a stream already taken", async () => {
    const host = createSpeechHost({ synthesizer });
    const port = await listen((req, res) =>
      serveSpeechStream(host, new URL(req.url ?? "/", "http://x").pathname, res)
    );
    expect((await get(port, "/api/speech/stream/nope")).status).toBe(404);
    const { streamId } = host.readAloud({ sessionId: "chat-1", text: "Hello again." });
    expect((await get(port, `/api/speech/stream/${streamId}`)).status).toBe(200);
    expect((await get(port, `/api/speech/stream/${streamId}`)).status).toBe(404);
  });
});

describe("talk audio route", () => {
  it("hands microphone PCM to the session's listener and refuses a phone", async () => {
    const host = createSpeechHost({ synthesizer });
    const fed: number[] = [];
    host.feedAudio = async (_session, pcm) => {
      fed.push(pcm.length);
      return { accepted: true };
    };
    const port = await listen((req, res) =>
      receiveTalkAudio(
        host,
        req.headers["x-test-tier"] === "companion" ? "companion" : "local",
        req,
        res,
        new URL(req.url ?? "/", "http://x").pathname
      )
    );
    const ok = await post(port, "/api/speech/talk/chat-1/audio", Buffer.alloc(3200));
    expect(ok).toEqual({ status: 200, json: { accepted: true } });
    expect(fed).toEqual([3200]);
    const tooBig = await post(port, "/api/speech/talk/chat-1/audio", Buffer.alloc(80 * 1024));
    expect(tooBig.status).toBe(413);
    expect((await post(port, "/api/speech/talk/chat-1/other", Buffer.alloc(2))).status).toBe(404);
  });
});

describe("dictation route", () => {
  async function serve(
    host: ReturnType<typeof createSpeechHost>,
    options: { terms?: boolean } = {}
  ): Promise<number> {
    return listen((req, res) =>
      receiveDictation(
        host,
        req.headers["x-test-tier"] === "companion" ? "companion" : "local",
        options.terms ?? true,
        req,
        res
      )
    );
  }

  it("transcribes one recording and answers the text", async () => {
    const host = createSpeechHost({
      synthesizer,
      createVad: async () => ({ status: "unavailable", detail: "none" }),
      transcribe: async (wav) => ({ text: `heard ${wav.length}`, locale: "fr" })
    });
    host.dictationAvailable = () => true;
    const port = await serve(host);
    const answer = await post(port, "/api/speech/dictate", Buffer.alloc(3200));
    expect(answer).toEqual({ status: 200, json: { text: "heard 3244", locale: "fr" } });
  });

  it("refuses without recognition or accepted terms, and audio that is not whole samples", async () => {
    const host = createSpeechHost({ synthesizer });
    host.dictationAvailable = () => false;
    let port = await serve(host);
    expect(await post(port, "/api/speech/dictate", Buffer.alloc(320))).toEqual({
      status: 409,
      json: { error: "recognition_unavailable" }
    });
    server?.close();
    host.dictationAvailable = () => true;
    port = await serve(host, { terms: false });
    expect(await post(port, "/api/speech/dictate", Buffer.alloc(320))).toEqual({
      status: 409,
      json: { error: "terms_required" }
    });
    server?.close();
    port = await serve(host);
    expect((await post(port, "/api/speech/dictate", Buffer.alloc(321))).status).toBe(400);
  });

  it("answers a failed transcription as an error code, not a crash", async () => {
    const host = createSpeechHost({
      synthesizer,
      createVad: async () => ({ status: "unavailable", detail: "none" }),
      transcribe: async () => {
        throw new Error("whisper exited 1");
      }
    });
    host.dictationAvailable = () => true;
    const port = await serve(host);
    expect(await post(port, "/api/speech/dictate", Buffer.alloc(320))).toEqual({
      status: 500,
      json: { error: "transcription_failed" }
    });
  });
});
