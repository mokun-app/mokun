import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { parseGgufHeader, readGgufHeader } from "./gguf-header.js";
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

  it("asks for more bytes at every place it can be cut", () => {
    const bytes = ggufBytes(MODEL);
    for (let end = 0; end < bytes.length; end += 1) {
      expect(parseGgufHeader(bytes.subarray(0, end))).toBe("short");
    }
  });

  it("survives any damaged byte without hanging or allocating on its word", () => {
    const bytes = ggufBytes(MODEL);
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
