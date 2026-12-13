import { createHash } from "node:crypto";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";
import { createSpeechModelCatalog } from "../speech/speech-model-files.js";
import { serveSpeechModelFile, serveSpeechModelManifest } from "./speech-model-route.js";

const SUPERTONIC = [
  "duration_predictor.int8.onnx",
  "text_encoder.int8.onnx",
  "vector_estimator.int8.onnx",
  "vocoder.int8.onnx",
  "tts.json",
  "unicode_indexer.bin",
  "voice.bin"
];

function stageSupertonic(root: string): void {
  const dir = path.join(root, "supertonic");
  mkdirSync(dir, { recursive: true });
  for (const name of SUPERTONIC) writeFileSync(path.join(dir, name), `bytes of ${name}`);
  writeFileSync(path.join(dir, "NOTICE.txt"), "notice");
  writeFileSync(path.join(dir, "README.md"), "readme");
  writeFileSync(path.join(dir, ".speech-stage.json"), JSON.stringify({ stamp: ["a1"], files: [] }));
}

function stageKokoroIncomplete(root: string): void {
  const dir = path.join(root, "kokoro-zh");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "model.int8.onnx"), "half");
}

let server: Server | undefined;
afterEach(() => server?.close());

function serve(root: string, hashFile?: (abs: string) => Promise<string>) {
  const catalog = createSpeechModelCatalog({
    env: { MOKUN_SPEECH_MODELS: root },
    ...(hashFile ? { hashFile } : {})
  });
  server = createServer((req, res) => {
    const pathname = (req.url ?? "/").split("?")[0] as string;
    if (pathname === "/api/speech/models") void serveSpeechModelManifest(catalog, res);
    else void serveSpeechModelFile(catalog, pathname, req.headers.range, res);
  });
  return new Promise<number>((resolve) =>
    server?.listen(0, "127.0.0.1", () => resolve((server?.address() as AddressInfo).port))
  );
}

function get(port: number, urlPath: string, range?: string) {
  return new Promise<{ status: number; headers: Record<string, unknown>; body: Buffer }>(
    (resolve, reject) => {
      request(
        { host: "127.0.0.1", port, path: urlPath, ...(range ? { headers: { Range: range } } : {}) },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks)
            })
          );
        }
      )
        .on("error", reject)
        .end();
    }
  );
}

describe("speech model routes", () => {
  it("lists only complete engines with correct sizes and digests", async () => {
    const root = makeTempDirSync("mokun-speech-models-");
    stageSupertonic(root);
    stageKokoroIncomplete(root);
    const port = await serve(root);
    const answer = await get(port, "/api/speech/models");
    expect(answer.status).toBe(200);
    const body = JSON.parse(answer.body.toString("utf8")) as {
      engines: Array<{
        id: string;
        version: string;
        files: Array<{ name: string; size: number; sha256: string }>;
      }>;
    };
    expect(body.engines.map((engine) => engine.id)).toEqual(["supertonic"]);
    const names = body.engines[0]?.files.map((file) => file.name) ?? [];
    expect(names).toEqual([...SUPERTONIC, "NOTICE.txt"].sort());
    const tts = body.engines[0]?.files.find((file) => file.name === "tts.json");
    expect(tts).toEqual({
      name: "tts.json",
      size: Buffer.byteLength("bytes of tts.json"),
      sha256: createHash("sha256").update("bytes of tts.json").digest("hex")
    });
    expect(body.engines[0]?.version).toMatch(/^[0-9a-f]{16}$/);
  });

  it("answers an empty list when nothing is staged", async () => {
    const port = await serve(makeTempDirSync("mokun-speech-models-empty-"));
    expect(JSON.parse((await get(port, "/api/speech/models")).body.toString())).toEqual({
      engines: []
    });
  });

  it("hashes each file once however often the manifest is read", async () => {
    const root = makeTempDirSync("mokun-speech-models-");
    stageSupertonic(root);
    let calls = 0;
    const port = await serve(root, async () => {
      calls += 1;
      return "ab".repeat(32);
    });
    await get(port, "/api/speech/models");
    await get(port, "/api/speech/models");
    expect(calls).toBe(SUPERTONIC.length + 1);
  });

  it("streams a file, resumes by range and refuses what the manifest does not list", async () => {
    const root = makeTempDirSync("mokun-speech-models-");
    stageSupertonic(root);
    const outside = makeTempDirSync("mokun-speech-models-outside-");
    writeFileSync(path.join(outside, "secret.txt"), "secret");
    symlinkSync(path.join(outside, "secret.txt"), path.join(root, "supertonic", "link.bin"));
    const port = await serve(root);
    const whole = await get(port, "/api/speech/models/supertonic/tts.json");
    expect(whole.status).toBe(200);
    expect(whole.headers["content-type"]).toBe("application/octet-stream");
    expect(whole.headers["content-length"]).toBe(String(whole.body.length));
    expect(whole.body.toString()).toBe("bytes of tts.json");

    const tail = await get(port, "/api/speech/models/supertonic/tts.json", "bytes=9-");
    expect(tail.status).toBe(206);
    expect(tail.headers["content-range"]).toBe("bytes 9-16/17");
    expect(tail.body.toString()).toBe("tts.json");
    const middle = await get(port, "/api/speech/models/supertonic/tts.json", "bytes=0-4");
    expect(middle.headers["content-range"]).toBe("bytes 0-4/17");
    expect(middle.body.toString()).toBe("bytes");
    expect((await get(port, "/api/speech/models/supertonic/tts.json", "bytes=99-")).status).toBe(
      416
    );

    for (const refused of [
      "/api/speech/models/supertonic/missing.bin",
      "/api/speech/models/kokoro-zh/model.int8.onnx",
      "/api/speech/models/supertonic/.speech-stage.json",
      "/api/speech/models/supertonic/README.md",
      "/api/speech/models/supertonic/link.bin",
      "/api/speech/models/supertonic/%2e%2e/supertonic/tts.json",
      "/api/speech/models/supertonic/../supertonic/tts.json",
      "/api/speech/models/supertonic/..%2Ftts.json",
      "/api/speech/models/supertonic/%5Ctts.json",
      "/api/speech/models/supertonic/%00",
      "/api/speech/models/supertonic/%zz",
      "/api/speech/models/supertonic/",
      "/api/speech/models/supertonic"
    ])
      expect((await get(port, refused)).status, refused).toBe(404);
  });

  it("serves a file in a subfolder by its relative name", async () => {
    const root = makeTempDirSync("mokun-speech-models-");
    stageSupertonic(root);
    mkdirSync(path.join(root, "supertonic", "dict"));
    writeFileSync(path.join(root, "supertonic", "dict", "jieba.dict.utf8"), "words");
    const port = await serve(root);
    const answer = await get(port, "/api/speech/models/supertonic/dict/jieba.dict.utf8");
    expect(answer.body.toString()).toBe("words");
    const manifest = JSON.parse((await get(port, "/api/speech/models")).body.toString());
    expect(manifest.engines[0].files.map((file: { name: string }) => file.name)).toContain(
      "dict/jieba.dict.utf8"
    );
  });
});
