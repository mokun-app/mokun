/**
 * Programs that work inside the Seatbelt sandbox only with a switch of their
 * own: the harness adds it to commands it runs itself, and tells the model
 * about one whose lack shows as a hang.
 */
import path from "node:path";

import { segmentCommandWord, splitShellCommandSegments } from "./shell/shell-command-segments.js";
import type { OsSandboxHelper } from "./os-sandbox-readiness.js";

interface InSandboxSwitch {
  flag: string;
  subcommands: readonly string[];
  /** The argv already carries a switch of this kind (the harness adds none then). */
  has: (args: readonly string[]) => boolean;
  /** Said up front to a contained command that lacks the switch: it hangs instead of failing. */
  silentHang?: (args: readonly string[]) => string | undefined;
}

const MSBUILD_NODE_SWITCH = /^(?:-{1,2}|\/)(?:m|maxcpucount)(?::(\d+))?$/i;

/**
 * Programs that need a switch of their own inside this Seatbelt sandbox.
 * SwiftPM starts a sandbox of its own, which cannot nest (it fails at once).
 * MSBuild hands a parallel build to worker nodes over sockets it creates in
 * `/tmp`; the sandbox keeps `/tmp` sockets closed (connecting there would
 * also reach nodes started outside it), so the build waits on its nodes
 * until it is killed, without one line of output. One node needs no socket.
 */
const IN_SANDBOX_SWITCHES: Readonly<Record<string, InSandboxSwitch>> = {
  swift: {
    flag: "--disable-sandbox",
    subcommands: ["build", "test", "run", "package"],
    has: (args) => args.includes("--disable-sandbox")
  },
  dotnet: {
    flag: "-m:1",
    subcommands: ["build", "test", "run", "pack", "publish", "msbuild"],
    has: (args) => args.some((arg) => MSBUILD_NODE_SWITCH.test(arg)),
    silentHang: (args) =>
      args.some((arg) => MSBUILD_NODE_SWITCH.exec(arg)?.[1] === "1")
        ? undefined
        : "In this sandbox `dotnet` needs `-m:1`: MSBuild's worker nodes talk over sockets in /tmp, which the sandbox keeps closed, so without it the build waits on them until it is killed, printing nothing. Pass `-m:1` (one node, no socket); no escalate needed."
  }
};

/**
 * `argv` with the program's own switch for running inside Seatbelt, for a
 * command the harness itself runs there (a verify build, the Done gate's test
 * run): without it the program fails before it starts or hangs.
 */
export function withInSandboxSwitch(argv: readonly string[]): string[] {
  const [program, subcommand, ...rest] = argv;
  const entry = program ? IN_SANDBOX_SWITCHES[path.basename(program)] : undefined;
  if (!entry || !subcommand || !entry.subcommands.includes(subcommand)) return [...argv];
  if (entry.has(rest)) return [...argv];
  return [program!, subcommand, entry.flag, ...rest];
}

/**
 * The note for a contained shell command whose program hangs in Seatbelt
 * without its switch; "" when no segment of `command` is one.
 */
export function inSandboxSwitchNote(
  helper: OsSandboxHelper | undefined,
  command: string | undefined
): string {
  if (helper !== "sandbox-exec" || !command) return "";
  for (const segment of splitShellCommandSegments(command)) {
    const program = segmentCommandWord(segment);
    const entry = IN_SANDBOX_SWITCHES[program];
    if (!entry?.silentHang) continue;
    const words = segment.trim().split(/\s+/);
    const at = words.findIndex((word) => path.basename(word).toLowerCase() === program);
    const args = words.slice(at + 1);
    if (at < 0 || !entry.subcommands.includes(args[0] ?? "")) continue;
    const note = entry.silentHang(args.slice(1));
    if (note) return note;
  }
  return "";
}

/** SwiftPM's own switch, for the note of a sandbox that could not nest. */
export const SWIFT_IN_SANDBOX_FLAG = IN_SANDBOX_SWITCHES.swift!.flag;

/** The Swift compiler's switch for its macro plugins, as a build setting that keeps the project's own flags. */
export const XCODE_IN_SANDBOX_SETTING = "'OTHER_SWIFT_FLAGS=$(inherited) -disable-sandbox'";
