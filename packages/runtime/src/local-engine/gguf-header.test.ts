import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  ggufHeaderLength,
  glanceAtGguf,
  parseGgufHeader,
  readGgufHeader,
  readGgufWeights
} from "./gguf-header.js";
import { ggufBytes } from "./gguf-test-support.js";

const MODEL = {
  "general.architecture": "quill",
  "general.type": "model",
  "general.base_model.0.repo_url": "https://huggingface.co/acme/Quill-30B",
  "quill.context_length": 262_144,
  "quill.block_count": 48,
  "tokenizer.ggml.tokens": ["a", "b", "quill"],
  "tokenizer.chat_template": "{{ messages }}"
};

describe("GGUF header", () => {
  it("reads what the model says about itself, behind its vocabulary too", async () => {
    const file = path.join(makeTempDirSync("mokun-gguf-"), "quill.gguf");
    const vocabulary = Array.from({ length: 200_000 }, (_, i) => `token-${i}`);
    writeFileSync(file, ggufBytes({ ...MODEL, "tokenizer.ggml.tokens": vocabulary }));
    expect(await readGgufHeader(file)).toEqual({
      architecture: "quill",
      type: "model",
      contextTokens: 262_144,
      layers: 48,
      chatTemplate: "{{ messages }}",
      baseModels: ["acme/Quill-30B"]
    });
  });

  it("tells experts and the word table from the other weights, in any part", async () => {
    const file = path.join(makeTempDirSync("mokun-gguf-"), "part.gguf");
    const start = ggufBytes(
      { "split.no": 1 },
      {
        "blk.0.ffn_up_exps.weight": 100,
        "blk.0.attn_q.weight": 0,
        "per_layer_token_embd.weight": 900
      }
    );
    writeFileSync(file, Buffer.concat([start, Buffer.alloc(3_000)]));
    expect(await readGgufWeights(file)).toEqual({
      allBytes: 3_000,
      expertBytes: 800,
      tableBytes: 2_100
    });
  });

  it("knows how many of a mixture's experts write a token", () => {
    const experts = { ...MODEL, "quill.expert_count": 128, "quill.expert_used_count": 8 };
    expect(parseGgufHeader(ggufBytes(experts))).toMatchObject({ expertShare: 0.0625 });
    expect(parseGgufHeader(ggufBytes(MODEL))).not.toHaveProperty("expertShare");
  });

  it("tells from the first bytes whether experts or a table are in it", () => {
    const start = (more: Record<string, number>) =>
      ggufBytes({
        "general.architecture": "quill",
        ...more,
        "tokenizer.ggml.tokens": Array.from({ length: 500 }, (_, i) => `token-${i}`)
      }).subarray(0, 300);
    expect(glanceAtGguf(start({}))).toEqual({ mixture: false, table: false });
    expect(
      glanceAtGguf(
        start({
          "quill.expert_count": 128,
          "quill.expert_used_count": 8,
          "quill.embedding_length_per_layer_input": 128
        })
      )
    ).toEqual({ mixture: true, table: true });
    expect(glanceAtGguf(Buffer.from("<!doctype html>"))).toBeNull();
  });

  it("measures the header of a part that names no model", () => {
    const part = ggufBytes({ "split.no": 1 }, { "blk.9.attn_q.weight": 0 });
    expect(ggufHeaderLength(Buffer.concat([part, Buffer.alloc(100)]))).toBe(part.length);
    expect(ggufHeaderLength(part.subarray(0, -1))).toBe("short");
  });

  it("asks for more bytes at every place it can be cut", () => {
    const bytes = ggufBytes(MODEL, { "output.weight": 0 });
    for (let end = 0; end < bytes.length; end += 1) {
      expect(parseGgufHeader(bytes.subarray(0, end))).toBe("short");
    }
  });

  it("survives any damaged byte without hanging or allocating on its word", () => {
    const bytes = ggufBytes(MODEL, { "output.weight": 0 });
    for (let at = 0; at < bytes.length; at += 1) {
      for (const value of [0x00, 0x7f, 0xff]) {
        const damaged = Buffer.from(bytes);
        damaged[at] = value;
        expect(() => parseGgufHeader(damaged)).not.toThrow();
      }
    }
  });

  it("gives nothing for a file that is something else or was cut off", async () => {
    const dir = makeTempDirSync("mokun-gguf-");
    writeFileSync(path.join(dir, "page.gguf"), "<!doctype html>");
    writeFileSync(path.join(dir, "cut.gguf"), ggufBytes(MODEL).subarray(0, 90));
    expect(await readGgufHeader(path.join(dir, "page.gguf"))).toBeNull();
    expect(await readGgufHeader(path.join(dir, "cut.gguf"))).toBeNull();
  });
});
