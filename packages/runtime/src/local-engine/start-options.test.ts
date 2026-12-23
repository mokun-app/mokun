import { describe, expect, it } from "vitest";

import { engineArgs, estimatorArgs, readStartOptions } from "./start-options.js";

describe("readStartOptions", () => {
  it("takes long and short names and tells the estimator what changes the need", () => {
    expect(readStartOptions("  --threads 8\n-ub 1024 --swa-full ")).toEqual({
      args: ["--threads", "8", "-ub", "1024", "--swa-full"],
      memoryArgs: ["-ub", "1024", "--swa-full"]
    });
    expect(readStartOptions()).toEqual({ args: [], memoryArgs: [] });
  });

  it.each([
    "--tools",
    "--host",
    "--port",
    "--api-key",
    "--api-key-file",
    "--cors-origins",
    "--path",
    "--agent",
    "--mcp-servers-config",
    "--mcp-servers-json",
    "--ui-mcp-proxy",
    "--connect",
    "--rpc",
    "--media-path",
    "--slot-save-path",
    "--log-file",
    "--log-prompts-dir",
    "--model-url",
    "--hf-repo",
    "--lora",
    "--chat-template-file"
  ])("refuses %s, which opens the engine or reads files", (name) => {
    expect(readStartOptions(`--threads 8 ${name} x`)).toEqual({
      args: [],
      memoryArgs: [],
      refused: name
    });
  });

  it("refuses a value that is none, a path, or missing", () => {
    expect(readStartOptions("--threads many").refused).toBe("--threads many");
    expect(readStartOptions("--device /dev/sda").refused).toBe("--device /dev/sda");
    expect(readStartOptions("--threads").refused).toBe("--threads");
    expect(readStartOptions("--threads=8").refused).toBe("--threads=8");
  });
});

describe("engineArgs", () => {
  it("guesses from the conversation without choices, and leaves the rest to the engine", () => {
    expect(engineArgs({})).toEqual(["--lazy-mode", "auto", "--spec-type", "ngram-mod"]);
    expect(estimatorArgs({})).toEqual([]);
  });

  it("brings every choice to the engine, typed options last", () => {
    const choices = {
      tableOnDisk: false,
      gpuLayers: 0,
      cacheBits: 8,
      startOptions: "--threads 4 -ctk q4_0"
    } as const;
    expect(engineArgs(choices).join(" ")).toBe(
      "--lazy-mode off --spec-type ngram-mod --n-gpu-layers 0 --cache-type-k q8_0 --cache-type-v q8_0 --threads 4 -ctk q4_0"
    );
    expect(estimatorArgs(choices).join(" ")).toBe(
      "--n-gpu-layers 0 --cache-type-k q8_0 --cache-type-v q8_0 -ctk q4_0"
    );
  });

  it("starts without typed options when one of them is not allowed", () => {
    expect(engineArgs({ startOptions: "--threads 4 --tools all" })).toEqual(engineArgs({}));
  });

  it("lets a typed way of guessing take the place of its own", () => {
    expect(engineArgs({ startOptions: "--spec-type none" })).toEqual([
      "--lazy-mode",
      "auto",
      "--spec-type",
      "none"
    ]);
  });
});
