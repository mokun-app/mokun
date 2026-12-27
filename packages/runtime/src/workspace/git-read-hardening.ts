/**
 * What the agent's git reads carry so the repository they read cannot run a
 * program through them or make them reach the network, with or without an OS
 * sandbox (`tools/git/git-read.ts`). On top of what every host inspect call
 * has (`host-git.ts`: no fsmonitor, no hooks, no external diff or textconv).
 * The app's own git display takes only those: it keeps the filters the user's
 * repository was accepted with.
 *
 * Settings travel as `-c` (above every config file, and kept by the sandbox
 * wrappers, which may drop `GIT_CONFIG_*`); git hands them and the environment
 * on to the git it starts inside a submodule.
 */

import { lstatSync } from "node:fs";
import path from "node:path";

import { filterNeutralizingSettings } from "./git-control-fingerprint.js";
import { hostGitInspectArgs, NO_DIFF_PROGRAMS } from "./host-git.js";

/** No signature program. */
const AGENT_READ_CONFIG = ["-c", "log.showSignature=false"] as const;

/**
 * No prompt, no index write, no fetch. `GIT_ALLOW_PROTOCOL` outranks every
 * `protocol.<name>.allow` of a repository and `:` names no protocol, so a
 * partial clone's missing object fails the read; git before 2.44 ignores
 * `GIT_NO_LAZY_FETCH` and is stopped by the protocol list alone.
 */
export const GIT_READ_ENV: Readonly<Record<string, string>> = {
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
  GIT_ALLOW_PROTOCOL: ":",
  GIT_NO_LAZY_FETCH: "1"
};

/** Subcommands that run a clean or process filter on work tree files. */
const FILTERING_SUBCOMMANDS: ReadonlySet<string> = new Set(["diff", "status"]);

const PATCH_SUBCOMMANDS: ReadonlySet<string> = new Set(["diff", "log", "show"]);

/**
 * `diff` / `log` / `show` without submodule patches: a repository's
 * `diff.submodule=diff` starts a second diff inside the submodule, with its
 * programs. `diff` gets the other flags from the inspect argv.
 */
function withoutNestedPrograms(args: readonly string[]): string[] {
  const verb = args[0] ?? "";
  if (!PATCH_SUBCOMMANDS.has(verb)) return [...args];
  const flags = verb === "diff" ? [] : NO_DIFF_PROGRAMS;
  return [verb, ...flags, "--submodule=short", ...args.slice(1)];
}

/** argv of one agent read; `filterOff` comes from {@link gitReadFilterSettings}. */
export function gitReadArgs(args: readonly string[], filterOff: readonly string[] = []): string[] {
  return [
    "--no-pager",
    ...AGENT_READ_CONFIG,
    ...filterOff.flatMap((setting) => ["-c", setting]),
    ...hostGitInspectArgs(withoutNestedPrograms(args))
  ];
}

/**
 * Output of one discovery probe: the index listing of a large repository.
 * @provenance cap
 */
export const GIT_READ_PROBE_MAX_BYTES = 64 * 1024 * 1024;

/** Runs one git command of the discovery below, itself hardened, and returns its stdout. */
export type GitReadRunner = (args: string[]) => Promise<string>;

async function filterDriverNames(dir: string | undefined, run: GitReadRunner): Promise<string[]> {
  const at = dir === undefined ? [] : ["-C", dir];
  const keys = await run([...at, "config", "--list", "--name-only", "-z"]);
  return keys.split("\0").flatMap((key) => /^filter\.(.*)\.[^.]+$/s.exec(key)?.[1] ?? []);
}

/** A checked-out submodule: a real directory holding its own `.git`. */
function isCheckedOut(dir: string): boolean {
  const stat = lstatSync(dir, { throwIfNoEntry: false });
  return (
    stat?.isDirectory() === true &&
    lstatSync(path.join(dir, ".git"), { throwIfNoEntry: false }) !== undefined
  );
}

/** The gitlinks of the repository at `dir` that are checked out, `.gitmodules` or not. */
async function checkedOutSubmodules(dir: string, run: GitReadRunner): Promise<string[]> {
  const staged = await run(["-C", dir, "ls-files", "--stage", "-z"]);
  const links = staged.split("\0").filter((entry) => entry.startsWith("160000 "));
  const paths = new Set(links.map((entry) => entry.slice(entry.indexOf("\t") + 1)));
  return [...paths].map((entry) => path.join(dir, entry)).filter(isCheckedOut);
}

/**
 * git looks into each checked-out submodule with that repository's own config,
 * so the drivers it names are part of this read.
 */
async function submoduleDriverNames(run: GitReadRunner): Promise<string[]> {
  const top = (await run(["rev-parse", "--show-toplevel"])).replace(/\r?\n$/, "");
  const names: string[] = [];
  const pending = await checkedOutSubmodules(top, run);
  for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
    names.push(...(await filterDriverNames(dir, run)));
    pending.push(...(await checkedOutSubmodules(dir, run)));
  }
  return names;
}

/**
 * `key=value` settings that switch off every filter driver configured where
 * this read looks; none for a subcommand that filters nothing. A failed
 * discovery rejects, so the read does not run.
 */
export async function gitReadFilterSettings(
  args: readonly string[],
  run: GitReadRunner
): Promise<string[]> {
  const verb = args[0] ?? "";
  if (!FILTERING_SUBCOMMANDS.has(verb)) return [];
  // The index against HEAD opens no work tree, so no submodule either.
  const indexOnly = args.includes("--cached") || args.includes("--staged");
  const names = new Set([
    ...(await filterDriverNames(undefined, run)),
    ...(indexOnly ? [] : await submoduleDriverNames(run))
  ]);
  // `-c` splits at the first `=`, so such a driver could not be switched off.
  const unnameable = [...names].find((name) => name.includes("="));
  if (unnameable !== undefined) {
    throw new Error(
      `git was not run: the repository configures a filter named "${unnameable}", which cannot be switched off for a read.`
    );
  }
  return filterNeutralizingSettings([...names]);
}
