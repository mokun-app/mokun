import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  parseWhisperDetectedLanguage,
  whisperAvailable,
  whisperBinary,
  whisperModel
} from "./transcribe-whisper.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("whisper.cpp in an installed Tauri app", () => {
  it("finds whisper-cli in tools/bin and the model in runtime/models/whisper", () => {
    // What prepare-backend-sidecar stages and tauri.release.conf.json installs.
    const resources = makeTempDirSync("mokun-tauri-resources-");
    const exe = process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
    const binary = path.join(resources, "tools", "bin", exe);
    const model = path.join(resources, "runtime", "models", "whisper", "ggml-base-q5_1.bin");
    mkdirSync(path.dirname(binary), { recursive: true });
    mkdirSync(path.dirname(model), { recursive: true });
    writeFileSync(binary, "");
    writeFileSync(model, "");
    vi.stubEnv("MOKUN_RESOURCES", resources);
    vi.stubEnv("MOKUN_BUNDLED_TOOLS", "");
    vi.stubEnv("MOKUN_WHISPER_CLI", "");
    vi.stubEnv("MOKUN_WHISPER_MODEL", "");

    expect(whisperBinary()).toBe(binary);
    expect(whisperModel()).toBe(model);
    expect(whisperAvailable()).toBe(true);
  });
});

describe("parseWhisperDetectedLanguage", () => {
  it("reads the language code and probability from whisper-cli's log", () => {
    const log = [
      "main: processing 'rec.wav' (87268 samples, 5.5 sec), lang = auto",
      "whisper_full_with_state: auto-detected language: ja (p = 0.912345)"
    ].join("\n");
    expect(parseWhisperDetectedLanguage(log)).toEqual({ language: "ja", probability: 0.912345 });
  });

  it("returns null when no language was reported", () => {
    expect(parseWhisperDetectedLanguage("whisper_print_timings: total time = 12 ms")).toBeNull();
  });
});
