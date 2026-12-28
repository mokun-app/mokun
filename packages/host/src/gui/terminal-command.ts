/**
 * The `mokun` command of an installed Mac or Windows app: a small script in the user's own command
 * folder that runs the app's bundled Node and CLI. Every start of a bundled runtime writes it again
 * when the app has moved; no shell profile and no PATH setting is touched. The Linux packages bring
 * their own `/usr/bin/mokun`.
 */

import { existsSync, lstatSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { homeIsRedirected, noteSuppressedError, writeFileAtomic } from "@mokun/runtime";

import { bundledResourceEnv } from "../commands/runtime.js";

/** In every script this module writes; a file without it belongs to someone else. */
export const TERMINAL_COMMAND_MARKER = "mokun-terminal-command";

const MOVED =
  "mokun: Mokun was moved or removed. Open the Mokun app again to restore this command.";

/** A file above this is not one of these scripts and is left unread. @provenance cap */
const MAX_SCRIPT_BYTES = 16 * 1024;

export interface TerminalCommandFacts {
  platform: NodeJS.Platform;
  execPath: string;
  /** What `bundledResourceEnv` says about `execPath`. */
  bundle: Record<string, string>;
  /** The Windows bundle's manifest says it was staged for a release. */
  releaseBuild: boolean;
  home: string;
  homeRedirected: boolean;
  env: NodeJS.ProcessEnv;
}

export interface TerminalCommandPlan {
  file: string;
  script: string;
  /** Windows writes only into the folder that is already on the user's PATH. */
  createFolder: boolean;
}

function shQuoted(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * Git Bash's own window hands a program pipes, which look like no terminal at all; `winpty`, which
 * comes with it, gives the program a console.
 */
const GIT_BASH_CONSOLE = [
  'if [ "$TERM_PROGRAM" = mintty ] && [ -t 0 ] && [ -t 1 ] && command -v winpty >/dev/null; then',
  '  set -- "$node" "$cli" "$@"',
  '  exec winpty "$@"',
  "fi"
];

function shScript(node: string, cli: string, beforeStart: readonly string[] = []): string {
  return [
    "#!/bin/sh",
    `# ${TERMINAL_COMMAND_MARKER}: written by the Mokun app, which rewrites it.`,
    `node=${shQuoted(node)}`,
    `cli=${shQuoted(cli)}`,
    'if [ ! -x "$node" ]; then',
    `  echo ${shQuoted(MOVED)} >&2`,
    "  exit 127",
    "fi",
    ...beforeStart,
    'exec "$node" "$cli" "$@"',
    ""
  ].join("\n");
}

/**
 * A path as a batch file holds it. cmd reads the file in the console's code page, so a user's
 * folder is named through its variable, which cmd expands without converting.
 */
function cmdQuoted(value: string, env: NodeJS.ProcessEnv): string {
  const literal = (text: string): string => text.replaceAll("%", "%%");
  for (const name of ["LOCALAPPDATA", "USERPROFILE"]) {
    const folder = env[name];
    if (folder && value.toLowerCase().startsWith(`${folder.toLowerCase()}\\`)) {
      return `"%${name}%${literal(value.slice(folder.length))}"`;
    }
  }
  return `"${literal(value)}"`;
}

function cmdScript(node: string, cli: string, env: NodeJS.ProcessEnv): string {
  const quotedNode = cmdQuoted(node, env);
  const quotedCli = cmdQuoted(cli, env);
  const ascii = [...quotedNode, ...quotedCli].every((char) => char.codePointAt(0)! < 128);
  return [
    "@echo off",
    `rem ${TERMINAL_COMMAND_MARKER}: written by the Mokun app, which rewrites it.`,
    "setlocal DisableDelayedExpansion",
    ...(ascii ? [] : ["chcp 65001 >nul"]),
    `if not exist ${quotedNode} goto moved`,
    `${quotedNode} ${quotedCli} %*`,
    "exit /b %errorlevel%",
    ":moved",
    `echo ${MOVED} 1>&2`,
    "exit /b 127",
    ""
  ].join("\r\n");
}

/** The bundle is an installed one that will still be there tomorrow. */
function isInstalledBundle(facts: TerminalCommandFacts): boolean {
  const root = facts.bundle.MOKUN_BUNDLE_ROOT;
  if (!root) return false;
  const nodeDir = path.posix.dirname(facts.execPath.replaceAll("\\", "/"));
  // Build output and a checkout's staged sidecar are not installations.
  if (/\/(DerivedData|src-tauri)\//.test(`${nodeDir}/`)) return false;
  if (facts.platform === "win32") return facts.releaseBuild;
  // A disk image and a translocated copy are read-only places that disappear.
  if (/\/(AppTranslocation|Volumes)\//.test(nodeDir)) return false;
  // Xcode copies the project's `Resources` folder as a folder of that name.
  return /\.app\/Contents\/Resources(\/Resources)?$/.test(nodeDir);
}

/** The scripts this installation gets; none where there is nothing to install. */
export function planTerminalCommand(facts: TerminalCommandFacts): TerminalCommandPlan[] {
  if (facts.platform !== "darwin" && facts.platform !== "win32") return [];
  if (facts.homeRedirected || !isInstalledBundle(facts)) return [];
  const windows = facts.platform === "win32";
  const paths = windows ? path.win32 : path.posix;
  const cli = paths.join(facts.bundle.MOKUN_BUNDLE_ROOT!, "host-dist", "bin.js");
  if (!windows) {
    return [
      {
        file: paths.join(facts.home, ".local", "bin", "mokun"),
        script: shScript(facts.execPath, cli),
        createFolder: true
      }
    ];
  }
  const localAppData = facts.env.LOCALAPPDATA;
  if (!localAppData) return [];
  const file = paths.join(localAppData, "Microsoft", "WindowsApps", "mokun");
  const slashed = (value: string): string => value.replaceAll("\\", "/");
  return [
    { file: `${file}.cmd`, script: cmdScript(facts.execPath, cli, facts.env), createFolder: false },
    // Git Bash finds a command only under its exact name, so it does not see `mokun.cmd`.
    {
      file,
      script: shScript(slashed(facts.execPath), slashed(cli), GIT_BASH_CONSOLE),
      createFolder: false
    }
  ];
}

/** Nothing there, or a script of ours that no longer says what it should. */
function needsWrite(file: string, script: string): boolean {
  let stat;
  try {
    stat = lstatSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }
  // A link or a folder is the user's own arrangement.
  if (!stat.isFile() || stat.size > MAX_SCRIPT_BYTES) return false;
  const current = readFileSync(file, "utf8");
  return current.includes(TERMINAL_COMMAND_MARKER) && current !== script;
}

/** Writes the planned script unless another program's file is in its place. */
export function writeTerminalCommand(plan: TerminalCommandPlan): boolean {
  if (!plan.createFolder && !existsSync(path.dirname(plan.file))) return false;
  if (!needsWrite(plan.file, plan.script)) return false;
  writeFileAtomic(plan.file, plan.script, { mode: 0o755 });
  return true;
}

function stagedForRelease(bundleRoot: string | undefined): boolean {
  if (!bundleRoot) return false;
  try {
    const manifest = JSON.parse(readFileSync(path.join(bundleRoot, "manifest.json"), "utf8")) as {
      release?: unknown;
    };
    return manifest.release === true;
  } catch (error) {
    noteSuppressedError("terminal-command.stagedForRelease", error, "probe");
    return false;
  }
}

function currentFacts(): TerminalCommandFacts {
  const bundle = bundledResourceEnv(process.execPath);
  return {
    platform: process.platform,
    execPath: process.execPath,
    bundle,
    releaseBuild: stagedForRelease(bundle.MOKUN_BUNDLE_ROOT),
    home: os.homedir(),
    homeRedirected: homeIsRedirected(),
    env: process.env
  };
}

/** Best-effort: a runtime serves the same without the command. */
export function installTerminalCommand(): void {
  try {
    for (const plan of planTerminalCommand(currentFacts())) writeTerminalCommand(plan);
  } catch (error) {
    noteSuppressedError("terminal-command.install", error, "best-effort");
  }
}
