import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { engineArgs } from "./start-options.js";
import { engineEnv, llamaCppLaunch, llamaCppProgram, readLlamaCppFailure } from "./llama-cpp.js";

const MODEL = {
  id: "quill-4b",
  file: "/models/quill.gguf",
  contextTokens: 32_768,
  idleMs: 90_500,
  cacheMiB: 4_096,
  options: engineArgs({})
};

describe("engineEnv", () => {
  it("keeps start options out that did not come from Mokun", () => {
    const env = { PATH: "/bin", LLAMA_ARG_TOOLS: "all", LLAMA_API_KEY: "x" };
    expect(engineEnv(env)).toEqual({ PATH: "/bin" });
  });
});

describe("llamaCppLaunch", () => {
  it("bounds the context and closes everything Mokun does not use", () => {
    const { args } = llamaCppLaunch("/engine/llama-server", MODEL);
    const line = args.join(" ");
    expect(line).toContain("--ctx-size 32768 --fit-ctx 16384");
    expect(line).toContain("--no-ui --cache-ram 4096 --offline");
    expect(line).toContain("--sleep-idle-seconds 91");
    expect(line).not.toContain("--mmproj");
  });

  it("needs a restart exactly when something about the start differs", () => {
    const key = (change: object) => llamaCppLaunch("/engine/s", { ...MODEL, ...change }).key;
    expect(key({})).toBe(key({}));
    expect(key({ idleMs: 0, needMiB: 9_000 })).toBe(key({}));
    expect(key({ contextTokens: 65_536 })).not.toBe(key({}));
    expect(key({ options: engineArgs({ cacheBits: 8 }) })).not.toBe(key({}));
    expect(key({ projectorFile: "/models/eyes.gguf" })).not.toBe(key({}));
  });

  it("uses only options the pinned engine is checked for", () => {
    const pin = JSON.parse(
      readFileSync(new URL("../../../../scripts/llama-cpp-pin.json", import.meta.url), "utf8")
    ) as { requiredOptions: string[] };
    const options = engineArgs({ tableOnDisk: false, gpuLayers: 4, cacheBits: 8 });
    const model = { ...MODEL, projectorFile: "/models/eyes.gguf", options };
    const { args } = llamaCppLaunch("/engine/s", model);
    const used = [
      ...args.filter((arg) => arg.startsWith("--")),
      "--host",
      "--port",
      "--api-key-file"
    ];
    expect(used.filter((option) => !pin.requiredOptions.includes(option))).toEqual([]);
  });
});

describe("llamaCppProgram", () => {
  it("finds the bundled program by the platform's name", () => {
    const resources = makeTempDirSync("mokun-engine-");
    mkdirSync(path.join(resources, "llama-cpp"));
    const file = path.join(resources, "llama-cpp", "llama-server.exe");
    writeFileSync(file, "");
    expect(llamaCppProgram("llama-server", { MOKUN_RESOURCES: resources }, "win32")).toBe(file);
  });
});

describe("readLlamaCppFailure", () => {
  it.each([
    [
      "out-of-memory",
      "0.16.2 E ggml_backend_metal_buffer_type_alloc_buffer: failed to allocate Metal buffer of 18 bytes (out of memory)"
    ],
    [
      "unsupported-model",
      "0.05.7 E llama_model_load: error loading model: unknown model architecture: 'heron'"
    ],
    [
      "damaged-file",
      "0.04.9 E llama_model_load: error loading model: tensor 'token_embd.weight' data is not within the file bounds, model is corrupted or incomplete"
    ],
    [
      "damaged-file",
      "0.00.0 E gguf_init_from_reader: invalid magic characters: '????', expected 'GGUF'"
    ],
    [
      "missing-file",
      "0.00.0 E gguf_init_from_file: failed to open GGUF file 'quill.gguf' (No such file or directory)"
    ],
    ["refused-options", "error: invalid argument: --lazy-mode"],
    ["refused-options", 'error while handling argument "--threads": stoi: no conversion'],
    ["unknown", "0.00.0 E srv  server_run_i: exiting due to model loading error"]
  ])("reads %s from the engine's own line", (code, line) => {
    const tail = `0.00.0 I srv  load_model: loading\n${line}\n`;
    expect(readLlamaCppFailure(tail)).toEqual({ code, detail: line });
  });
});
