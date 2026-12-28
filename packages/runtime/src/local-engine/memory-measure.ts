/** Asks the bundled engine what this computer has and what a model needs. */

import { execFile } from "node:child_process";
import os from "node:os";
import { promisify } from "node:util";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { readGgufWeights, type GgufWeights } from "./gguf-header.js";
import { engineEnv, llamaCppProgram, llamaCppSibling } from "./llama-cpp.js";
import { MemoryLines, programStamp } from "./memory-lines.js";
import {
  AUTOMATIC_CONTEXT_TOKENS,
  MIN_CONTEXT_TOKENS,
  parseDevices,
  parseMemoryNeed,
  type EngineDevice,
  type MemoryBudget,
  type MemoryLine,
  type MemoryNeed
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

export interface MachineMemory extends MemoryBudget {
  devices: EngineDevice[];
  totalMiB: number;
}

async function run(program: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(program, args, {
    env: engineEnv(process.env),
    timeout: MEASURE_TIMEOUT_MS,
    windowsHide: true
  });
  return stdout;
}

/** Whether the program starts at all: a Linux older than the one it was built on lacks what it links to. */
export async function programRuns(program: string): Promise<boolean> {
  try {
    await run(program, ["--version"]);
    return true;
  } catch (error) {
    noteSuppressedError("memory-measure.runs", error, "best-effort");
    // Ended for taking too long: a slow drive, not a broken program.
    return (error as { killed?: boolean }).killed === true;
  }
}

/** Apple Metal and integrated/UMA graphics share the computer's plain memory instead of carrying their own. */
const SHARED_GPU_NAME =
  /\(UMA\)|\b(Intel\(R\) (UHD|HD|Iris)|Radeon\(TM\) Graphics|Radeon [678]80M|Radeon 890M|Radeon 80[56]0S|llvmpipe)\b/i;

/** Whether a device uses the computer's own plain memory rather than dedicated VRAM. */
export const isSharedMemoryDevice = (device: EngineDevice): boolean =>
  device.id.startsWith("MTL") || SHARED_GPU_NAME.test(device.name);

/** Whether a graphics card has memory of its own; Apple's chips and integrated GPUs share the computer's. */
const hasOwnMemory = (devices: readonly EngineDevice[]): boolean =>
  devices.some((device) => !isSharedMemoryDevice(device));

export function machineMemoryOf(devices: EngineDevice[], totalBytes: number): MachineMemory {
  const totalMiB = Math.round(totalBytes / MIB);
  const graphics = devices.reduce((sum, device) => sum + device.totalMiB, 0);
  const plain = Math.round(totalMiB * (1 - SYSTEM_SHARE));
  return {
    devices,
    totalMiB,
    budgetMiB: graphics > 0 ? graphics : plain,
    ...(hasOwnMemory(devices) ? { expertRoomMiB: plain } : {})
  };
}

/** Plain memory programs can still get: what is free, and what the system only keeps in case it is read again. */
export const availableMiB = (): number => process.availableMemory() / MIB;

/** All the memory there is, the graphics cards' own included; shared-memory GPUs do not add to plain RAM. */
export const allMemoryMiB = ({ devices, totalMiB }: MachineMemory): number =>
  devices
    .filter((device) => !isSharedMemoryDevice(device))
    .reduce((sum, device) => sum + device.totalMiB, totalMiB);

/** The engine's own limit.
 * @provenance external */
const MOST_CACHE_MIB = 8_192;

/** The part of a model's need that falls on plain memory: what a graphics card cannot take. */
export const plainNeedMiB = (memory: MachineMemory, needMiB: number): number =>
  memory.expertRoomMiB === undefined ? needMiB : Math.max(0, needMiB - memory.budgetMiB);

/** What is left for the beginnings of other chats beside a model; they are kept in plain memory. */
export function cacheRoomMiB(memory: MachineMemory, needMiB: number): number {
  const room = (memory.expertRoomMiB ?? memory.budgetMiB) - plainNeedMiB(memory, needMiB);
  return Math.round(Math.min(MOST_CACHE_MIB, Math.max(0, room)));
}

const machines = new Map<string, Promise<MachineMemory>>();

/** Asked once per server binary: hardware does not change under a running process. */
export function machineMemory(engineFile?: string): Promise<MachineMemory> {
  const server = engineFile?.trim() || llamaCppProgram("llama-server");
  const cacheKey = server ?? "";
  let cached = machines.get(cacheKey);
  if (!cached) {
    cached = (async () => {
      let devices: EngineDevice[] = [];
      try {
        if (server) devices = parseDevices(await run(server, ["--list-devices"]));
      } catch (error) {
        noteSuppressedError("memory-measure.devices", error, "best-effort");
      }
      return machineMemoryOf(devices, os.totalmem());
    })();
    machines.set(cacheKey, cached);
  }
  return cached;
}

/** The engine reads a table from the disk when it is larger than this (`--lazy-mode auto`).
 * @provenance external */
const DISK_TABLE_BYTES = 4 * 1024 * MIB;

const lines = new Map<string, Promise<MemoryLine | null>>();
let kept: MemoryLines | undefined;

function fitParamsProgram(engineFile?: string): string | null {
  return llamaCppSibling(engineFile, "llama-fit-params") ?? llamaCppProgram("llama-fit-params");
}

/** What an installed model needs, asked once per file and engine; null when the engine cannot tell. */
export function memoryLineOf(
  model: MeasuredFiles,
  /** Tells a replaced file from the one measured. */
  stamp: string,
  engineFile?: string
): Promise<MemoryLine | null> {
  const program = fitParamsProgram(engineFile);
  const key = [program ?? "", model.files[0], stamp, model.tableOnDisk, ...(model.args ?? [])].join(
    "\0"
  );
  const known = lines.get(key);
  if (known) return known;
  const measured = keptOrMeasured(model, key, program).then((line) => {
    if (!line) lines.delete(key);
    return line;
  });
  lines.set(key, measured);
  return measured;
}

async function keptOrMeasured(
  model: MeasuredFiles,
  key: string,
  program: string | null
): Promise<MemoryLine | null> {
  if (!program) return null;
  kept ??= new MemoryLines();
  const keptKey = `${programStamp(program)}\0${key}`;
  const known = kept.get(keptKey);
  if (known) return known;
  const line = await measureMemoryLine(model, program);
  if (line) await kept.put(keptKey, line);
  return line;
}

export interface MeasuredFiles {
  /** All parts, the first one first. */
  files: readonly string[];
  trainedTokens: number;
  /** Part of a mixture's experts that write one token. */
  expertShare?: number | undefined;
  /** Whether its table is read from the disk; the engine decides by size when absent. */
  tableOnDisk?: boolean | undefined;
  /** Start options that change the need. */
  args?: readonly string[];
}

/** Asks the engine's estimator at two lengths. It counts a table it will read from the disk; that is taken off. */
export async function measureMemoryLine(
  model: MeasuredFiles,
  program: string | null = llamaCppProgram("llama-fit-params")
): Promise<MemoryLine | null> {
  const [first] = model.files;
  if (!program || !first) return null;
  const longTokens = Math.min(model.trainedTokens, AUTOMATIC_CONTEXT_TOKENS);
  const shortTokens = Math.min(MIN_CONTEXT_TOKENS, Math.floor(longTokens / 2));
  const needAt = async (tokens: number) =>
    parseMemoryNeed(
      await run(program, ["-m", first, "-c", String(tokens), "-fitp", "on", ...(model.args ?? [])])
    );
  try {
    const [short, long, weights] = await Promise.all([
      needAt(shortTokens),
      needAt(longTokens),
      Promise.all(model.files.map(readGgufWeights))
    ]);
    if (!short || !long) return null;
    const sum = (of: keyof GgufWeights) =>
      weights.reduce((total, part) => total + (part?.[of] ?? 0), 0);
    const table = sum("tableBytes");
    const onDisk = table > 0 && (model.tableOnDisk ?? table > DISK_TABLE_BYTES);
    const loadedTableMiB = onDisk ? 0 : Math.round(table / MIB);
    const tableMiB = onDisk ? Math.round(table / MIB) : 0;
    const experts = sum("expertBytes");
    const active = experts * (model.expertShare ?? 1);
    // Layers kept off the graphics chip are read straight from the file, which the estimator does not count.
    const allMiB = Math.round(sum("allBytes") / MIB);
    const inMemory = (need: MemoryNeed) => ({
      ...need,
      modelMiB: Math.max(need.modelMiB, allMiB) - tableMiB
    });
    return {
      shortTokens,
      short: inMemory(short),
      longTokens,
      long: inMemory(long),
      tableMiB,
      ...(loadedTableMiB > 0 ? { loadedTableMiB } : {}),
      readMiB: Math.max(
        1,
        Math.max(short.modelMiB, allMiB) - Math.round((table + experts - active) / MIB)
      ),
      ...(experts > 0
        ? { experts: { allMiB: Math.round(experts / MIB), readMiB: Math.round(active / MIB) } }
        : {})
    };
  } catch (error) {
    noteSuppressedError("memory-measure.line", error, "best-effort");
    return null;
  }
}
