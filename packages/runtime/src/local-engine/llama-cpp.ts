/**
 * llama.cpp as Mokun's own engine: where its programs are, how a model is
 * started, and what its last words mean. Pinned and staged by
 * `scripts/stage-llama-cpp.mjs`; a new start option also goes into
 * `requiredOptions` of `scripts/llama-cpp-pin.json`.
 */

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { childSafeEnv } from "../platform/user-tool-env.js";
import type { EngineFailure, EngineFailureCode, EngineLaunch } from "./engine-types.js";
import { LOCAL_ENGINE_SLOTS } from "./local-engine-settings.js";
import { MIN_CONTEXT_TOKENS } from "./memory-plan.js";

export type LlamaCppProgram = "llama-server" | "llama-fit-params";

function candidateDirs(env: NodeJS.ProcessEnv): string[] {
  const resources = env.MOKUN_RESOURCES?.trim();
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
  return [
    ...(resources ? [path.join(resources, "llama-cpp")] : []),
    path.join(repo, "packages/swift-gui/Mokun/Resources/llama-cpp"),
    path.join(repo, "apps/tauri-gui/src-tauri/resources/llama-cpp")
  ];
}

/** The bundled program, or null when this build carries none. */
export function llamaCppProgram(
  program: LlamaCppProgram,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string | null {
  const file = platform === "win32" ? `${program}.exe` : program;
  const found = candidateDirs(env).map((dir) => path.join(dir, file));
  return found.find((candidate) => existsSync(candidate)) ?? null;
}

/** A companion program sitting beside a user-chosen `engineFile`, or null when absent. */
export function llamaCppSibling(
  engineFile: string | undefined,
  program: LlamaCppProgram,
  platform: NodeJS.Platform = process.platform
): string | null {
  const trimmed = engineFile?.trim();
  if (!trimmed) return null;
  const file = platform === "win32" ? `${program}.exe` : program;
  const candidate = path.join(path.dirname(trimmed), file);
  return existsSync(candidate) ? candidate : null;
}

/** llama.cpp takes any start option from the environment too; only those Mokun passes count. */
export function engineEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(childSafeEnv(env)).filter(([name]) => !/^LLAMA_/i.test(name))
  );
}

export interface LlamaCppModel {
  /** The id chats name it by. */
  id: string;
  file: string;
  /** Lets the model see images. */
  projectorFile?: string;
  /** The context window to open. Without a ceiling the server takes the model's whole training window. */
  contextTokens: number;
  idleMs: number;
  needMiB?: number;
  /** Memory for the beginnings of other chats, so going back to one is quick. */
  cacheMiB: number;
  /** What the user chose, as options (`start-options.ts`). */
  options: readonly string[];
  /** Whose states are kept on disk. */
  states?: EngineLaunch["states"];
}

/** The start of `model` with `command`; the same input gives the same key, whatever the idle time. */
export function llamaCppLaunch(command: string, model: LlamaCppModel): EngineLaunch {
  const args = [
    "--model",
    model.file,
    ...(model.projectorFile ? ["--mmproj", model.projectorFile] : []),
    "--alias",
    model.id,
    "--ctx-size",
    String(model.contextTokens),
    "--fit-ctx",
    String(Math.min(MIN_CONTEXT_TOKENS, model.contextTokens)),
    "--parallel",
    String(LOCAL_ENGINE_SLOTS),
    "--jinja",
    "--cors-origins",
    "localhost",
    "--no-ui",
    "--cache-ram",
    String(model.cacheMiB),
    "--offline",
    ...model.options
  ];
  // The host ends an idle engine; should the host itself be gone, the engine still lets go of the model.
  const sleep =
    model.idleMs > 0
      ? ["--sleep-idle-seconds", String(Math.max(1, Math.ceil(model.idleMs / 1000)))]
      : [];
  const key = createHash("sha256")
    .update([command, ...args].join("\0"))
    .digest("hex")
    .slice(0, 16);
  return {
    key,
    model: model.id,
    command,
    args: [...args, ...sleep],
    idleMs: model.idleMs,
    ...(model.needMiB ? { needMiB: model.needMiB } : {}),
    ...(model.states ? { states: model.states } : {})
  };
}

/** The engine's own log lines, most telling first. */
const FAILURE_LINES: ReadonlyArray<readonly [EngineFailureCode, RegExp]> = [
  ["out-of-memory", /failed to allocate|unable to allocate|out of memory|OutOfDeviceMemory/i],
  ["unsupported-model", /unknown model architecture/],
  ["missing-file", /failed to open GGUF file/],
  ["refused-options", /^error: invalid argument|^error while handling argument/m],
  [
    "damaged-file",
    /not within the file bounds|invalid magic characters|failed to read key-value pairs/
  ]
];

/** What the last output of a server that ended says; lines it marks as errors carry the detail. */
export function readLlamaCppFailure(tail: string): EngineFailure {
  const code = FAILURE_LINES.find(([, pattern]) => pattern.test(tail))?.[0] ?? "unknown";
  const lines = tail.split("\n").filter((line) => line.trim().length > 0);
  const errors = lines.filter((line) => /^([\d.]+ E |error)/.test(line));
  return { code, detail: (errors.length > 0 ? errors : lines).join("\n") };
}
