/**
 * One running engine: started in a process group of its own, watched until it
 * answers, stopped with everything it started. The record it leaves in the
 * engine's folder lets the next host end it when this one was killed.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";

import { hostSpawnCwd } from "../platform/host-spawn-cwd.js";
import { signalProcessGroup } from "../platform/process-group.js";
import { llamaSlotFile, PERSIST_TIMEOUT_MS } from "./llama-slot-client.js";
import { isPidRunning, readPidStartTime } from "../utils/process-identity.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import type { EngineHome } from "./engine-home.js";
import { SavedStates } from "./saved-states.js";
import type { EngineFailure, EngineLaunch } from "./engine-types.js";
import { readLlamaCppFailure, engineEnv } from "./llama-cpp.js";

/** Pause between two looks at whether a loading engine answers.
 * @provenance design */
const HEALTH_POLL_MS = 100;
/** An engine asked to stop may still finish a step; past this it is killed.
 * @provenance cap */
export const STOP_GRACE_MS = 10_000;
/** Largest model load from a slow drive; past this a hung engine is ended.
 * @provenance cap */
export const STARTUP_TIMEOUT_MS = 10 * 60_000;
/** The engine's last output, kept to explain a failure.
 * @provenance cap */
const LOG_TAIL_CHARS = 8_000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function answers(
  url: string,
  key?: string,
  timeoutMs = STOP_GRACE_MS
): Promise<number | null> {
  try {
    const response = await fetch(url, {
      ...(key ? { headers: { authorization: `Bearer ${key}` } } : {}),
      signal: AbortSignal.timeout(timeoutMs)
    });
    await response.body?.cancel();
    return response.status;
  } catch (error) {
    noteSuppressedError("engine-process.answers", error, "probe");
    return null;
  }
}

async function openedContext(baseUrl: string, key: string): Promise<number | undefined> {
  try {
    const response = await fetch(new URL("/props", baseUrl), {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(STOP_GRACE_MS)
    });
    const settings = asRecord(asRecord(await response.json())?.default_generation_settings);
    return typeof settings?.n_ctx === "number" ? settings.n_ctx : undefined;
  } catch (error) {
    noteSuppressedError("engine-process.context", error, "probe");
    return undefined;
  }
}

async function untilGone(pid: number, deadlineMs: number): Promise<boolean> {
  const deadline = Date.now() + deadlineMs;
  while (isPidRunning(pid)) {
    if (Date.now() >= deadline) return false;
    await pause(HEALTH_POLL_MS);
  }
  return true;
}

/** An engine falls asleep by its own clock, set when it started: a longer time counts from the next start. */
export const idleTime = (asked: number, ofEngine: number): number =>
  asked === 0 || ofEngine === 0 ? asked || ofEngine : Math.min(asked, ofEngine);

export class EngineProcess {
  /** Resolves once the process is gone, whoever ended it. */
  readonly exited: Promise<void>;
  /** The conversation length it opened, once loaded: it takes less than asked for when memory is short. */
  contextTokens: number | undefined;
  private tail = "";
  private gone = false;
  private spawnError: Error | undefined;

  private constructor(
    private readonly child: ChildProcess,
    readonly launch: EngineLaunch,
    readonly baseUrl: string,
    private readonly home: EngineHome,
    log: (line: string) => void
  ) {
    const collect = (chunk: string) => {
      this.tail = `${this.tail}${chunk}`.slice(-LOG_TAIL_CHARS);
      log(chunk.trimEnd());
    };
    child.stdout?.setEncoding("utf8").on("data", collect);
    child.stderr?.setEncoding("utf8").on("data", collect);
    this.exited = new Promise((resolve) => {
      const done = () => {
        this.gone = true;
        this.home.forgetProcess();
        resolve();
      };
      child.once("close", done);
      child.once("error", (error) => {
        this.spawnError = error;
        done();
      });
    });
  }

  static async start(
    launch: EngineLaunch,
    home: EngineHome,
    log: (line: string) => void
  ): Promise<EngineProcess> {
    const port = await home.claimPort();
    home.apiKey();
    const child = spawn(
      launch.command,
      [
        ...launch.args,
        ...(launch.states ? ["--slot-save-path", new SavedStates(home.statesDir).prepare()] : []),
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--api-key-file",
        home.keyFile
      ],
      {
        cwd: hostSpawnCwd(),
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        env: engineEnv(process.env)
      }
    );
    const running = new EngineProcess(child, launch, home.baseUrl(), home, log);
    if (child.pid) {
      const startTime = readPidStartTime(child.pid);
      home.recordProcess({ pid: child.pid, ...(startTime ? { startTime } : {}) });
    }
    return running;
  }

  /** Waits until the model is loaded; the failure when the engine ended or hung instead. */
  async loaded(timeoutMs = STARTUP_TIMEOUT_MS): Promise<EngineFailure | null> {
    const health = new URL("/health", this.baseUrl).href;
    const deadline = Date.now() + timeoutMs;
    while (!this.gone) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        await this.stop();
        return { code: "unknown", detail: "the engine did not answer in time" };
      }
      if ((await answers(health, undefined, Math.min(STOP_GRACE_MS, remaining))) === 200) {
        this.contextTokens = await openedContext(this.baseUrl, this.home.apiKey());
        return null;
      }
      if (Date.now() >= deadline) {
        await this.stop();
        return { code: "unknown", detail: "the engine did not answer in time" };
      }
      await Promise.race([
        pause(Math.min(HEALTH_POLL_MS, Math.max(1, deadline - Date.now()))),
        this.exited
      ]);
    }
    return this.failure();
  }

  /** Why it ended, read from its last lines. */
  failure(): EngineFailure {
    if (this.spawnError) {
      const missing = !existsSync(this.launch.command);
      return {
        code: missing ? "engine-missing" : "unknown",
        detail: unknownErrorMessage(this.spawnError)
      };
    }
    return readLlamaCppFailure(this.tail);
  }

  private async save(chat: string): Promise<void> {
    const model = this.launch.states;
    const states = new SavedStates(this.home.statesDir);
    if (!model || !(await states.hasRoomFor(0, model.mostBytes))) return;
    const name = states.chat(chat, model.owner);
    const saved = await llamaSlotFile(this.baseUrl, "save", name, {
      apiKey: this.home.apiKey(),
      timeoutMs: PERSIST_TIMEOUT_MS
    });
    if (saved.ok) await states.settle(name);
    else states.remove(name);
  }

  /** With `chat`: leaves that conversation on disk, so it goes on at once when the model is back. */
  async stop(chat?: string): Promise<void> {
    const { pid } = this.child;
    if (this.gone || !pid) return;
    if (chat) await this.save(chat);
    // Windows can only force a program without a window to end; the engine has nothing to save.
    signalProcessGroup(pid, process.platform === "win32" ? "SIGKILL" : "SIGTERM");
    const kill = setTimeout(() => signalProcessGroup(pid, "SIGKILL"), STOP_GRACE_MS);
    await this.exited;
    clearTimeout(kill);
  }
}

/** What tells one start of the engine from the next; undefined while none runs. */
export function engineRunId(home: EngineHome): string | undefined {
  const record = home.recordedProcess();
  return record && `${record.pid} ${record.startTime ?? ""}`;
}

/**
 * Whether the recorded process is still the engine: the same start time, or —
 * where none can be read — a server on our port that takes our key and turns
 * away a request without it.
 */
async function isOurEngine(home: EngineHome): Promise<boolean> {
  const record = home.recordedProcess();
  if (!record || !isPidRunning(record.pid)) return false;
  if (record.startTime) return readPidStartTime(record.pid) === record.startTime;
  const models = `${home.baseUrl()}/models`;
  return (await answers(models)) === 401 && (await answers(models, home.apiKey())) === 200;
}

/** Ends an engine whose host was killed, so its memory is free and its port is ours again. */
export async function endLeftoverEngine(home: EngineHome): Promise<boolean> {
  const record = home.recordedProcess();
  const ours = await isOurEngine(home);
  if (record && ours) {
    signalProcessGroup(record.pid, "SIGTERM");
    if (!(await untilGone(record.pid, STOP_GRACE_MS))) {
      signalProcessGroup(record.pid, "SIGKILL");
      if (!(await untilGone(record.pid, STOP_GRACE_MS))) {
        noteSuppressedError(
          "engine-process.leftover",
          new Error(`process ${record.pid} does not end`),
          "best-effort"
        );
      }
    }
  }
  home.forgetProcess();
  return ours;
}
