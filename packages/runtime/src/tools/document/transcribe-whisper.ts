/**
 * Portable transcription tier: whisper.cpp
 * (`whisper-cli`, built from the pinned source by `scripts/stage-whisper.mjs`)
 * with the bundled `ggml-base-q5_1` model. The platform-services adapter is the
 * only caller; on macOS the helper's SpeechAnalyzer comes first.
 *
 * whisper-cli decodes WAV / MP3 / FLAC / OGG itself. Other containers (m4a,
 * aac, aiff, caf, video) are converted with the system's `afconvert` on macOS;
 * elsewhere they are refused with the formats that work (no ffmpeg bundled).
 */

import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { execFileInProcessGroup } from "../../platform/process-group.js";
import { resolveTool, toolExecOptions } from "../../utils/bundled-tools.js";
import type { TranscriptResult } from "./platform-services.js";
import { currentToolCallSignal } from "../../utils/tool-call-context.js";
import { reportToolProgress } from "../tool-progress.js";
import { phrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
/**
 * Safety cap on one conversion or transcription. Transcription time scales
 * with the recording's length, which a compressed container does not reveal up
 * front, so the bound is not a learned per-call deadline.
 * @provenance cap
 */
const WHISPER_TIMEOUT_MS = 30 * 60_000;
/** Decoded by whisper-cli directly. */
const NATIVE_AUDIO = new Set(["wav", "mp3", "flac", "ogg"]);

interface WhisperPin {
  version: string;
  model: { file: string };
}

function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
}

function pin(): WhisperPin | null {
  try {
    return JSON.parse(
      readFileSync(path.join(repoRoot(), "scripts", "whisper-pin.json"), "utf8")
    ) as WhisperPin;
  } catch (error) {
    noteSuppressedError("transcribe-whisper.pin", error, "probe");
    return null;
  }
}

/** whisper-cli: MOKUN_WHISPER_CLI, the bundled tools/bin, or the dev build of the pinned source. */
export function whisperBinary(): string | null {
  const override = process.env.MOKUN_WHISPER_CLI?.trim();
  if (override) return existsSync(override) ? override : null;
  const name = process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
  const bundled = resolveTool(name);
  if (bundled !== name && existsSync(bundled)) return bundled;
  const pinned = pin();
  if (!pinned) return null;
  const dev = path.join(
    repoRoot(),
    ".cache",
    "whisper",
    `whisper.cpp-${pinned.version.replace(/^v/, "")}`,
    "build",
    "bin",
    name
  );
  return existsSync(dev) ? dev : null;
}

/** The model: MOKUN_WHISPER_MODEL, the bundle's runtime/models/whisper, or the dev cache. */
export function whisperModel(): string | null {
  const override = process.env.MOKUN_WHISPER_MODEL?.trim();
  if (override) return existsSync(override) ? override : null;
  const file = pin()?.model.file ?? "ggml-base-q5_1.bin";
  const resources = process.env.MOKUN_RESOURCES?.trim();
  const candidates = [
    ...(resources ? [path.join(resources, "runtime", "models", "whisper", file)] : []),
    path.join(repoRoot(), ".cache", "whisper", "model", file)
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

export function whisperAvailable(): boolean {
  return Boolean(whisperBinary() && whisperModel());
}

interface WhisperJson {
  result?: { language?: string };
  transcription?: Array<{ offsets?: { from?: number; to?: number }; text?: string }>;
}

/** Last `progress = N%` that whisper-cli's `-pp` printed in this stderr chunk. */
export function lastWhisperProgress(chunk: string): number | null {
  const matches = Array.from(chunk.matchAll(/progress\s*=\s*(\d{1,3})%/g));
  const last = matches.at(-1)?.[1];
  return last === undefined ? null : Math.min(100, Number(last));
}

export interface DetectedLanguage {
  /** whisper's language code (ISO 639-1, e.g. `fr`). */
  language: string;
  /** whisper's probability for that code, 0..1. */
  probability: number;
}

/** The `auto-detected language: fr (p = 0.998)` line whisper-cli prints, or null when absent. */
export function parseWhisperDetectedLanguage(stderr: string): DetectedLanguage | null {
  const match = /auto-detected language:\s*([a-z]{2,3})\s*\(p\s*=\s*([0-9.]+)\)/i.exec(stderr);
  if (!match) return null;
  const probability = Number(match[2]);
  return Number.isFinite(probability)
    ? { language: match[1]!.toLowerCase(), probability: Math.min(1, probability) }
    : null;
}

interface WhisperRun {
  binary: string;
  model: string;
  /** A file whisper-cli decodes. */
  input: string;
  scratch: string;
  env: NodeJS.ProcessEnv | undefined;
  signal: AbortSignal | undefined;
}

/** Runs `run` on a decodable copy of the file (converted on macOS when the container is not native). */
async function withWhisperInput<T>(
  filePath: string,
  run: (context: WhisperRun) => Promise<T>
): Promise<T> {
  const binary = whisperBinary();
  const model = whisperModel();
  if (!binary || !model) throw new Error("whisper.cpp is not installed (whisper-cli + model)");
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const scratch = await mkdtemp(path.join(tmpdir(), "mokun-whisper-"));
  // Every step runs in its own process group: a cancelled call or the
  // runtime's exit stops a half-hour transcription instead of orphaning it.
  const env = toolExecOptions().env;
  const signal = currentToolCallSignal();
  try {
    let input = filePath;
    if (!NATIVE_AUDIO.has(ext)) {
      if (process.platform !== "darwin") {
        throw new Error(
          `.${ext} cannot be transcribed here — convert it to WAV, MP3, FLAC or OGG first`
        );
      }
      input = path.join(scratch, "audio.wav");
      reportToolProgress({
        activity: phrase("progress.converting_for_transcription", {
          file: path.basename(filePath)
        })
      });
      await execFileInProcessGroup(
        "/usr/bin/afconvert",
        ["-f", "WAVE", "-d", "LEI16@16000", "-c", "1", filePath, input],
        { env, timeout: WHISPER_TIMEOUT_MS, signal }
      );
    }
    return await run({ binary, model, input, scratch, env, signal });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/** The spoken language of a recording from whisper's language ID (its first window), or null. */
export async function whisperDetectLanguage(filePath: string): Promise<DetectedLanguage | null> {
  return withWhisperInput(filePath, async ({ binary, model, input, env, signal }) => {
    const { stderr } = await execFileInProcessGroup(
      binary,
      ["-m", model, "-f", input, "-l", "auto", "-dl"],
      { env, timeout: WHISPER_TIMEOUT_MS, signal }
    );
    return parseWhisperDetectedLanguage(stderr);
  });
}

/** Transcribe with whisper.cpp; `languages[0]` as the spoken language, else auto-detect. */
export async function whisperTranscribe(
  filePath: string,
  languages: readonly string[] = []
): Promise<TranscriptResult> {
  const language = (languages[0] ?? "auto").toLowerCase().split(/[-_]/)[0]!;
  const name = path.basename(filePath);
  return withWhisperInput(filePath, async ({ binary, model, input, scratch, env, signal }) => {
    const out = path.join(scratch, "transcript");
    await execFileInProcessGroup(
      binary,
      [
        "-m",
        model,
        "-f",
        input,
        "-l",
        language,
        "-oj",
        "-of",
        out,
        "-np",
        "-pp",
        "-t",
        String(Math.max(1, Math.min(8, cpus().length - 1)))
      ],
      {
        env,
        timeout: WHISPER_TIMEOUT_MS,
        maxBuffer: 32 * 1024 * 1024,
        signal,
        onStderr: (chunk) => {
          const percent = lastWhisperProgress(chunk);
          if (percent !== null)
            reportToolProgress({
              activity: phrase("progress.transcribing_percent", { file: name, percent })
            });
        }
      }
    );
    const json = JSON.parse(await readFile(`${out}.json`, "utf8")) as WhisperJson;
    const segments = (json.transcription ?? [])
      .map((segment) => ({
        start: (segment.offsets?.from ?? 0) / 1000,
        end: (segment.offsets?.to ?? 0) / 1000,
        text: (segment.text ?? "").trim()
      }))
      .filter((segment) => segment.text);
    return {
      locale: json.result?.language ?? language,
      duration: segments.length ? segments[segments.length - 1]!.end : 0,
      segments
    };
  });
}

/**
 * Transcribe one utterance held in memory (a WAV the caller built): the same
 * whisper.cpp path as a file, through a scratch copy that is removed afterwards.
 */
export async function whisperTranscribeWav(
  wav: Buffer,
  languages: readonly string[] = []
): Promise<TranscriptResult> {
  const scratch = await mkdtemp(path.join(tmpdir(), "mokun-utterance-"));
  try {
    const file = path.join(scratch, "utterance.wav");
    await writeFile(file, wav);
    return await whisperTranscribe(file, languages);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
