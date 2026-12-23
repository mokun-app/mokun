/**
 * Choices as the engine's start options, and which further ones a user may
 * type. The engine also has options that open it to the network, run tools or
 * read any file; so the list says what is allowed, and a value is a number or
 * one of the option's own words, never a path or an address.
 */

import type { LocalModelChoices } from "./local-engine-settings.js";

interface StartOption {
  names: readonly string[];
  /** Absent: the option stands alone. */
  value?: RegExp;
  /** Changes what the model needs, so the estimator is given it too. */
  memory?: true;
}

const WHOLE = /^\d+$/;
const NUMBER = /^-?\d+(\.\d+)?$/;
const CACHE_TYPE = /^(f32|f16|bf16|q8_0|q5_0|q5_1|q4_0|q4_1|iq4_nl)$/;

const START_OPTIONS: readonly StartOption[] = [
  // The processor's part.
  { names: ["--threads", "-t"], value: WHOLE },
  { names: ["--threads-batch", "-tb"], value: WHOLE },
  { names: ["--prio"], value: /^-?[0-3]$/ },
  { names: ["--poll"], value: WHOLE },
  { names: ["--numa"], value: /^(distribute|isolate|numactl)$/ },
  // How much is worked on at once.
  { names: ["--batch-size", "-b"], value: WHOLE, memory: true },
  { names: ["--ubatch-size", "-ub"], value: WHOLE, memory: true },
  { names: ["--flash-attn", "-fa"], value: /^(on|off|auto)$/, memory: true },
  // Where the weights go.
  { names: ["--load-mode", "-lm"], value: /^(auto|none|mmap|mlock|mmap\+mlock|dio)$/ },
  { names: ["--no-repack", "-nr"], memory: true },
  { names: ["--device", "-dev"], value: /^[A-Za-z]+\d*(,[A-Za-z]+\d*)*$/, memory: true },
  { names: ["--split-mode", "-sm"], value: /^(none|layer|row|tensor)$/, memory: true },
  { names: ["--tensor-split", "-ts"], value: /^\d+(\.\d+)?(,\d+(\.\d+)?)*$/, memory: true },
  { names: ["--main-gpu", "-mg"], value: WHOLE, memory: true },
  { names: ["--cpu-moe", "-cmoe"], memory: true },
  { names: ["--n-cpu-moe", "-ncmoe"], value: WHOLE, memory: true },
  { names: ["--n-cpu-ffn", "-ncffn"], value: WHOLE, memory: true },
  { names: ["--moe-cache-mib"], value: WHOLE },
  { names: ["--moe-cache-cpu-share"], value: NUMBER },
  { names: ["--moe-cache-fit"] },
  // The conversation.
  { names: ["--cache-type-k", "-ctk"], value: CACHE_TYPE, memory: true },
  { names: ["--cache-type-v", "-ctv"], value: CACHE_TYPE, memory: true },
  { names: ["--no-kv-offload", "-nkvo"], memory: true },
  { names: ["--swa-full"], memory: true },
  { names: ["--ctx-checkpoints", "-ctxcp"], value: WHOLE },
  { names: ["--checkpoint-min-step", "-cms"], value: WHOLE },
  { names: ["--cache-ram", "-cram"], value: NUMBER },
  { names: ["--cache-reuse"], value: WHOLE },
  // Writing.
  { names: ["--repeat-penalty"], value: NUMBER },
  { names: ["--repeat-last-n"], value: NUMBER },
  { names: ["--frequency-penalty"], value: NUMBER },
  { names: ["--dry-multiplier"], value: NUMBER },
  { names: ["--spec-type"], value: /^(none|draft-mtp|ngram-(simple|map-k|map-k4v|mod))$/ },
  // Images.
  { names: ["--image-min-tokens"], value: WHOLE },
  { names: ["--image-max-tokens"], value: WHOLE }
];

export interface TypedOptions {
  /** For the engine. */
  args: string[];
  /** Those of them the estimator is given. */
  memoryArgs: string[];
  /** The first word that is not allowed; then nothing is passed on. */
  refused?: string;
}

export class RefusedStartOption extends Error {
  readonly code = "refused";
  constructor(option: string) {
    super(`The start option ${option} is not allowed`);
    this.name = "RefusedStartOption";
  }
}

/** Reads what a user typed, `--threads 8 --swa-full`. */
export function readStartOptions(text = ""): TypedOptions {
  const words = text.split(/\s+/).filter(Boolean);
  const args: string[] = [];
  const memoryArgs: string[] = [];
  while (words.length > 0) {
    const name = words.shift()!;
    const option = START_OPTIONS.find(({ names }) => names.includes(name));
    if (!option) return { args: [], memoryArgs: [], refused: name };
    const value = option.value ? words.shift() : undefined;
    if (option.value && !option.value.test(value ?? "")) {
      return { args: [], memoryArgs: [], refused: value ? `${name} ${value}` : name };
    }
    const given = value === undefined ? [name] : [name, value];
    args.push(...given);
    if (option.memory) memoryArgs.push(...given);
  }
  return { args, memoryArgs };
}

/** The choices that are start options of their own, before the typed ones: the engine takes the last. */
function chosenArgs({ gpuLayers, cacheBits }: LocalModelChoices): string[] {
  return [
    ...(gpuLayers === undefined ? [] : ["--n-gpu-layers", String(gpuLayers)]),
    ...(cacheBits === 8 ? ["--cache-type-k", "q8_0", "--cache-type-v", "q8_0"] : [])
  ];
}

/**
 * Text that stands in the conversation already is guessed ahead from there and only checked, without a second
 * model. Changing a file writes 1.5 to 4 times as fast, new text at the same speed (measured on an M4 Pro with a
 * 4B model and a 35B mixture, short prompts and 6,000 tokens). A type given later adds to it, `none` too, so a
 * typed one takes its place.
 */
const GUESS_FROM_CONVERSATION = ["--spec-type", "ngram-mod"];

/** What the engine is started with besides the model and its length. */
export function engineArgs(choices: LocalModelChoices): string[] {
  const table = choices.tableOnDisk;
  const typed = readStartOptions(choices.startOptions).args;
  return [
    "--lazy-mode",
    table === undefined ? "auto" : table ? "on" : "off",
    ...(typed.includes("--spec-type") ? [] : GUESS_FROM_CONVERSATION),
    ...chosenArgs(choices),
    ...typed
  ];
}

/** The part of them that changes how much memory the model needs, for the estimator. */
export const estimatorArgs = (choices: LocalModelChoices): string[] => [
  ...chosenArgs(choices),
  ...readStartOptions(choices.startOptions).memoryArgs
];
