/**
 * Engines of other makers that are quicker than Mokun's own with some models.
 * Mokun names them with a link and runs none of them; one the user starts is
 * found like every other server (`provider/known-local-servers.ts`).
 *
 * Splash runs a few model families from the same GGUF file, so it is named only
 * beside a model it runs. Which ones those are comes from its release
 * (`splash-models.json`, `scripts/update-splash-models.mjs`). Basalt and NInfer
 * need model files of their own, so the graphics card decides.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { childSafeEnv } from "../platform/user-tool-env.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { GgufHeader } from "./gguf-header.js";
import type { FasterEngine, FasterEngineHint } from "./local-library-types.js";
import type { EngineDevice } from "./memory-plan.js";
import splash from "./splash-models.json" with { type: "json" };

const execFileAsync = promisify(execFile);

/** Both programs only read what the system already knows.
 * @provenance cap */
const ASK_TIMEOUT_MS = 10_000;

const SPLASH: FasterEngine = {
  id: "splash",
  name: "Splash",
  url: "https://github.com/incoai/splash"
};
const BASALT: FasterEngine = {
  id: "basalt",
  name: "Basalt",
  url: "https://github.com/jesdga95/basalt"
};
const NINFER: FasterEngine = {
  id: "ninfer",
  name: "NInfer",
  url: "https://github.com/iamwavecut/ninfer-all"
};

/** Compute capability of NVIDIA's card generations, as `nvidia-smi` states it.
 * @provenance external */
const PASCAL = 6;
/** The first of the Blackwell cards people have at home.
 * @provenance external */
const BLACKWELL = 12;

export interface NvidiaCard {
  name: string;
  computeCapability: number;
}

/** What decides whether an engine runs here. */
export interface Machine {
  platform: NodeJS.Platform;
  arch: string;
  devices: readonly EngineDevice[];
  /** On a Mac. */
  macOS?: string;
  nvidia?: NvidiaCard;
}

/** `NVIDIA GeForce RTX 5080, 12.0` of `nvidia-smi`; the strongest card counts. */
export function parseNvidiaCards(output: string): NvidiaCard | undefined {
  const cards = output.split("\n").flatMap((line): NvidiaCard[] => {
    const [, name, capability] = /^\s*(.+?),\s*(\d+\.\d+)\s*$/.exec(line) ?? [];
    return name && capability ? [{ name, computeCapability: Number(capability) }] : [];
  });
  return cards.sort((a, b) => b.computeCapability - a.computeCapability)[0];
}

function atLeast(version: string, least: string): boolean {
  return version.localeCompare(least, "en", { numeric: true }) >= 0;
}

export function splashRunsHere({ platform, devices, macOS }: Machine): boolean {
  const chip = Number(/^Apple M(\d+)/.exec(devices[0]?.name ?? "")?.[1] ?? 0);
  const { appleChip, macOS: least } = splash.requires;
  return platform === "darwin" && chip >= appleChip && atLeast(macOS ?? "0", least);
}

/** Told by its shape, as Splash itself does: a model made from one of its families is one of them. */
export function splashRunsModel({ architecture, width, layers, guessLayers }: GgufHeader): boolean {
  if (!splash.architectures.includes(architecture) || !layers) return false;
  const working = layers - (guessLayers ?? 0);
  return splash.families.some((family) => family.width === width && family.layers === working);
}

function enginesForCard({ arch, nvidia }: Machine): FasterEngine[] {
  const capability = nvidia?.computeCapability ?? 0;
  return [
    ...(capability >= BLACKWELL ? [BASALT] : []),
    ...(capability >= PASCAL && arch === "x64" ? [NINFER] : [])
  ];
}

/** The hint for this computer and these models; undefined when there is nothing to say. */
export function fasterEngineHint(
  machine: Machine,
  models: readonly { name: string; header: GgufHeader }[],
  hidden: readonly string[] = []
): FasterEngineHint | undefined {
  const shown = (engines: FasterEngine[]) => engines.filter(({ id }) => !hidden.includes(id));
  if (splashRunsHere(machine)) {
    const engines = shown([SPLASH]);
    const running = models.filter(({ header }) => splashRunsModel(header)).map(({ name }) => name);
    return engines.length > 0 && running.length > 0
      ? { engines, models: [...new Set(running)] }
      : undefined;
  }
  const engines = shown(enginesForCard(machine));
  return engines.length > 0 && machine.nvidia ? { engines, card: machine.nvidia.name } : undefined;
}

async function ask(program: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync(program, args, {
      env: childSafeEnv(process.env),
      timeout: ASK_TIMEOUT_MS,
      windowsHide: true
    });
    return stdout;
  } catch (error) {
    // A computer without the card has no such program.
    noteSuppressedError("faster-engines.ask", error, "probe");
    return undefined;
  }
}

let asked: Promise<Machine> | undefined;

/** Asked once per process: neither the card nor the system changes under a running one. */
export function thisMachine(devices: readonly EngineDevice[]): Promise<Machine> {
  asked ??= (async () => {
    const { platform, arch } = process;
    const macOS =
      platform === "darwin" ? (await ask("/usr/bin/sw_vers", ["-productVersion"]))?.trim() : "";
    const cards =
      platform === "darwin"
        ? undefined
        : await ask("nvidia-smi", ["--query-gpu=name,compute_cap", "--format=csv,noheader"]);
    const nvidia = parseNvidiaCards(cards ?? "");
    return {
      platform,
      arch,
      devices,
      ...(macOS ? { macOS } : {}),
      ...(nvidia ? { nvidia } : {})
    };
  })();
  return asked;
}
