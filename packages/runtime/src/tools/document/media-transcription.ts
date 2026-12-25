/**
 * Folder-wide transcription: recordings
 * are read only on explicit use unless the user opts a folder in after seeing
 * what it costs. The opt-in is a host fact about a folder on this machine
 * (`<config>/media-transcription.json`), not a chat setting: once a folder is
 * in, the knowledge index admits its audio/video files and transcribes them
 * like any other document (transcripts live in the document cache — the
 * folder is never written).
 *
 * Owner of: the opt-in set, the cost plan the clients show before asking.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { findWorkspaceFiles } from "../../workspace/workspace-scan-utils.js";
import { mokunConfigDir } from "../../utils/config-dir.js";
import { readMediaDuration } from "./media-duration.js";
import { getPlatformCapabilities, MEDIA_EXTENSIONS } from "./platform-services.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

/**
 * Seconds of work per second of audio. Measured 2026-10-01 on an M4 Pro
 * (28 s of German speech): SpeechAnalyzer 0.015, whisper.cpp base-q5_1 0.014
 * on Metal and 0.018–0.026 CPU-only (8 / 4 threads). Rounded up for older
 * Macs; the x64 CPU factor is a conservative guess, not a measurement.
 */
const SECONDS_PER_AUDIO_SECOND = {
  helper: 0.04,
  whisperAppleSilicon: 0.05,
  whisperCpu: 0.15
} as const;
/** Per-file overhead (engine start, decode, cache write). */
const SECONDS_PER_FILE = 1.5;
/** When a container is not understood: ~128 kbit/s. */
const FALLBACK_BYTES_PER_SECOND = 16_000; // @provenance derived 128 kbit/s expressed in bytes
const MAX_PLANNED_FILES = 5_000; // @provenance cap
/** The knowledge index's folder profile (dot dirs are skipped by the walk; build/dist are ordinary folders here). */
const FOLDER_IGNORED_DIRS = new Set(["node_modules", "__pycache__", "venv"]);

const MEDIA_FILE_RE = new RegExp(`\\.(${MEDIA_EXTENSIONS.join("|")})$`, "i");
const OPT_IN_FILE = "media-transcription.json";

export function isMediaPath(filePath: string): boolean {
  return MEDIA_FILE_RE.test(filePath);
}

function storePath(configDir?: string): string {
  return path.join(configDir ?? mokunConfigDir(), OPT_IN_FILE);
}

function canonical(folder: string): string {
  try {
    return realpathSync(folder);
  } catch {
    return path.resolve(folder);
  }
}

let cached: { file: string; folders: string[] } | null = null;

function readFolders(configDir?: string): string[] {
  const file = storePath(configDir);
  if (cached?.file === file) return cached.folders;
  let folders: string[] = [];
  try {
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as { folders?: unknown };
      folders = Array.isArray(parsed.folders)
        ? parsed.folders.filter((f): f is string => typeof f === "string")
        : [];
    }
  } catch (error) {
    console.warn(
      `[media-transcription] ignoring unreadable ${file}: ${unknownErrorMessage(error)}`
    );
  }
  cached = { file, folders };
  return folders;
}

/** Folders whose recordings the user chose to transcribe. */
export function mediaTranscriptionFolders(configDir?: string): readonly string[] {
  return readFolders(configDir);
}

/** Is this audio/video file inside a folder the user opted in? (The index's admission rule.) */
export function mediaTranscriptionEnabledFor(filePath: string, configDir?: string): boolean {
  if (!isMediaPath(filePath)) return false;
  const folders = readFolders(configDir);
  if (!folders.length) return false;
  const target = canonical(filePath);
  return folders.some((folder) => {
    const rel = path.relative(folder, target);
    return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  });
}

export async function setMediaTranscription(
  folder: string,
  enabled: boolean,
  configDir?: string
): Promise<readonly string[]> {
  const target = canonical(folder);
  const current = readFolders(configDir).filter((f) => f !== target);
  const folders = enabled ? [...current, target] : current;
  const file = storePath(configDir);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify({ folders }, null, 2)}\n`);
  cached = { file, folders };
  return folders;
}

export interface FolderTranscriptionPlan {
  folder: string;
  enabled: boolean;
  /** A speech engine exists here; when false, `reason` says why. */
  available: boolean;
  engine: "helper" | "whisper" | null;
  reason?: string;
  files: number;
  sizeBytes: number;
  /** Total length of the recordings; `durationExact` false when some came from file size. */
  durationSeconds: number;
  durationExact: boolean;
  /** Expected wall time to transcribe everything once, in the background. */
  estimatedSeconds: number;
  /** A few file names (folder-relative) for the dialog. */
  examples: string[];
  /** More recordings than were looked at. */
  truncated: boolean;
}

function speedFactor(engine: "helper" | "whisper" | null): number {
  if (engine === "helper") return SECONDS_PER_AUDIO_SECOND.helper;
  return process.platform === "darwin" && process.arch === "arm64"
    ? SECONDS_PER_AUDIO_SECOND.whisperAppleSilicon
    : SECONDS_PER_AUDIO_SECOND.whisperCpu;
}

/** What transcribing a folder's recordings would take — the numbers the opt-in dialog shows. */
export async function planFolderTranscription(
  folder: string,
  options: { configDir?: string } = {}
): Promise<FolderTranscriptionPlan> {
  const root = canonical(folder);
  const caps = await getPlatformCapabilities();
  const engine = caps.transcribe.available
    ? caps.transcribe.engine === "whisper"
      ? "whisper"
      : "helper"
    : null;
  const relPaths = await findWorkspaceFiles({
    workspaceRoot: root,
    limit: MAX_PLANNED_FILES + 1,
    filePattern: MEDIA_FILE_RE,
    ignoredDirs: FOLDER_IGNORED_DIRS
  });
  const truncated = relPaths.length > MAX_PLANNED_FILES;
  const files = relPaths.slice(0, MAX_PLANNED_FILES);
  let sizeBytes = 0;
  let durationSeconds = 0;
  let durationExact = true;
  for (const rel of files) {
    const abs = path.join(root, rel);
    const duration = await readMediaDuration(abs);
    let size = 0;
    try {
      size = (await stat(abs)).size;
    } catch (error) {
      console.warn(`[media-transcription] cannot stat ${rel}: ${unknownErrorMessage(error)}`);
    }
    sizeBytes += size;
    if (duration) {
      durationSeconds += duration.seconds;
      if (!duration.exact) durationExact = false;
    } else {
      durationSeconds += size / FALLBACK_BYTES_PER_SECOND;
      durationExact = false;
    }
  }
  return {
    folder: root,
    enabled: mediaTranscriptionFolders(options.configDir).includes(root),
    available: engine !== null,
    engine,
    ...(engine ? {} : { reason: caps.transcribe.reason ?? "no speech engine on this computer" }),
    files: files.length,
    sizeBytes,
    durationSeconds: Math.round(durationSeconds),
    durationExact,
    estimatedSeconds: files.length
      ? Math.ceil(durationSeconds * speedFactor(engine) + files.length * SECONDS_PER_FILE)
      : 0,
    examples: files.slice(0, 5),
    truncated
  };
}

/** Forget the cached opt-in set. An index pass starts with it: the opt-ins may have been written from another thread. */
export function resetMediaTranscriptionCache(): void {
  cached = null;
}
