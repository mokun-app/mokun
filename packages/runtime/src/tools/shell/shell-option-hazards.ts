/**
 * Which options of a command run another program or write a file, and whether a
 * segment's arguments carry one. Read by the read-only proof
 * (`shell-read-only.ts`) and the runner grants (`shell-runner-hazards.ts`).
 */

import type { ShellWord } from "../../sandbox/shell/shell-words.js";

/**
 * Options that run another program or write a file. `long` rows are
 * `[name, minPrefix]`: the shortest abbreviation the tool accepts (GNU getopt
 * and git's parse-options take any unambiguous prefix; ripgrep takes none, so
 * its minimum is the full name). `short` letters count anywhere in a cluster
 * (`-nO`, `-ofile`).
 */
export interface OptionHazards {
  readonly long: ReadonlyArray<readonly [name: string, minPrefix: number]>;
  readonly short?: string;
  /** Single-dash words that take a value (`-project`), exact. */
  readonly single?: readonly string[];
  /** Options whose value can be harmless; any other value (or form) stays a hazard. */
  readonly safeValues?: ReadonlyArray<{
    readonly long?: string;
    readonly short?: string;
    readonly ok: (value: string) => boolean;
  }>;
}

export const GIT_HAZARDS: OptionHazards = {
  long: [
    ["ext-diff", 3],
    ["textconv", 5],
    ["output", 3],
    ["filters", 3]
  ]
};
export const GIT_GREP_HAZARDS: OptionHazards = {
  long: [...GIT_HAZARDS.long, ["open-files-in-pager", 2]],
  short: "O"
};
export const TOOL_HAZARDS: Readonly<Record<string, OptionHazards>> = {
  sort: {
    long: [
      ["compress-program", 2],
      ["output", 1]
    ],
    short: "o"
  },
  rg: {
    long: [
      ["pre", 3],
      ["pre-glob", 8],
      ["hostname-bin", 12]
    ]
  },
  ag: { long: [["pager", 3]] },
  tree: { long: [["output", 1]], short: "o" },
  file: { long: [["compile", 2]], short: "C" }
};
function abbreviatesLongOption(name: string, option: string, minPrefix: number): boolean {
  return name.length >= minPrefix && option.startsWith(name);
}

/** How many words a hazard-listed option with a harmless value spans (0: not such an option). */
function safeOptionValue(arg: string, next: string | undefined, hazards: OptionHazards): number {
  for (const { long, short, ok } of hazards.safeValues ?? []) {
    if (long !== undefined && arg === `--${long}`) return next !== undefined && ok(next) ? 2 : 0;
    if (long !== undefined && arg.startsWith(`--${long}=`)) {
      return ok(arg.slice(long.length + 3)) ? 1 : 0;
    }
    if (short !== undefined && arg === `-${short}`) return next !== undefined && ok(next) ? 2 : 0;
    if (short !== undefined && arg.startsWith(`-${short}`) && !arg.startsWith("--")) {
      return ok(arg.slice(2)) ? 1 : 0;
    }
  }
  return 0;
}

export function hasHazardousOption(
  args: readonly string[],
  hazards: OptionHazards | undefined
): boolean {
  if (!hazards) return false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--") return false;
    const consumed = safeOptionValue(arg, args[i + 1], hazards);
    if (consumed > 0) {
      i += consumed - 1;
      continue;
    }
    if (hazards.single?.includes(arg.split("=")[0]!)) return true;
    if (arg.startsWith("--")) {
      const name = arg.slice(2).split("=")[0]!;
      if (hazards.long.some(([option, min]) => abbreviatesLongOption(name, option, min))) {
        return true;
      }
    } else if (hazards.short && arg.startsWith("-")) {
      if ([...hazards.short].some((letter) => arg.includes(letter, 1))) return true;
    }
  }
  return false;
}

/** `$VAR`, `$(…)`, backticks and brace lists can spell any option at run time; a glob cannot start one. */
export function expandsToUnknownText(word: ShellWord): boolean {
  return word.expands && /[$`{]/.test(word.text);
}
