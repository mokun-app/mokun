/** Asks the bundled engine what this computer has and what a model needs. */

import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

import { childSafeEnv } from "../platform/user-tool-env.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { llamaCppProgram } from "./llama-cpp.js";
import {
  AUTOMATIC_CONTEXT_TOKENS,
  MIN_CONTEXT_TOKENS,
  parseDevices,
  parseMemoryNeed,
  type EngineDevice,
  type MemoryLine
} from "./memory-plan.js";

const execFileAsync = promisify(execFile);

/** Both programs read a header or ask a driver: well under a second, seconds from a network drive.
 * @provenance cap */
const MEASURE_TIMEOUT_MS = 60_000;
/** @provenance derived */
const MIB = 1024 * 1024;
/** Part of plain memory left to everything else where no graphics driver names its own limit.
 * @provenance design */
const SYSTEM_SHARE = 0.25;

export interface MachineMemory {
  devices: EngineDevice[];
  /** What a model may take: the graphics memory, or plain memory less the system's part. */
  budgetMiB: number;
  totalMiB: number;
}

async function run(program: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(program, args, {
    env: childSafeEnv(process.env),
    timeout: MEASURE_TIMEOUT_MS,
    windowsHide: true
  });
  return stdout;
}

export function machineMemoryOf(devices: EngineDevice[], totalBytes: number): MachineMemory {
  const totalMiB = Math.round(totalBytes / MIB);
  const graphics = devices.reduce((sum, device) => sum + device.totalMiB, 0);
  return {
    devices,
    totalMiB,
    budgetMiB: graphics > 0 ? graphics : Math.round(totalMiB * (1 - SYSTEM_SHARE))
  };
}

let machine: Promise<MachineMemory> | undefined;

/** Asked once per process: hardware does not change under a running one. */
export function machineMemory(): Promise<MachineMemory> {
  machine ??= (async () => {
    const server = llamaCppProgram("llama-server");
    let devices: EngineDevice[] = [];
    try {
      if (server) devices = parseDevices(await run(server, ["--list-devices"]));
    } catch (error) {
      noteSuppressedError("memory-measure.devices", error, "best-effort");
    }
    return machineMemoryOf(devices, os.totalmem());
  })();
  return machine;
}

const lines = new Map<string, Promise<MemoryLine | null>>();

/** What the model needs, read from its header; null when the engine cannot tell. */
export function memoryLineOf(
  file: string,
  trainedTokens: number,
  /** Tells a replaced file from the one measured. */
  stamp: string
): Promise<MemoryLine | null> {
  const key = `${file}\0${stamp}`;
  const known = lines.get(key);
  if (known) return known;
  const measured = measure(file, trainedTokens).catch((error: unknown) => {
    noteSuppressedError("memory-measure.line", error, "best-effort");
    lines.delete(key);
    return null;
  });
  lines.set(key, measured);
  return measured;
}

async function measure(file: string, trainedTokens: number): Promise<MemoryLine | null> {
  const program = llamaCppProgram("llama-fit-params");
  if (!program) return null;
  const longTokens = Math.min(trainedTokens, AUTOMATIC_CONTEXT_TOKENS);
  const shortTokens = Math.min(MIN_CONTEXT_TOKENS, Math.floor(longTokens / 2));
  const [short, long] = await Promise.all(
    [shortTokens, longTokens].map(async (tokens) =>
      parseMemoryNeed(await run(program, ["-m", file, "-c", String(tokens), "-fitp", "on"]))
    )
  );
  return short && long ? { shortTokens, short, longTokens, long } : null;
}
