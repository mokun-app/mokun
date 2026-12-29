/** The command line of the terminal client: `mokun [folder] [prompt]` and its options. */

import { statSync } from "node:fs";
import path from "node:path";

export interface StartOptions {
  folder: string;
  /** Opens the project's last chat instead of a new one. */
  continueLast: boolean;
  /** Opens this chat: an id, or its beginning. */
  resume?: string;
  model?: string;
  /** Approval mode the first chat starts in. */
  mode?: string;
  /** Sent as the first message. */
  prompt?: string;
}

export type StartRequest =
  | { kind: "open"; options: StartOptions }
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "error"; message: string };

export const USAGE = `Usage: mokun [folder] [options]

Opens Mokun in this folder, or in the one named.

  -c, --continue        open the last chat of the project
  -r, --resume <chat>   open a chat by its id
  -m, --model <model>   model for this chat
      --mode <mode>     ask, accept-edits, full-auto or plan
      --prompt <text>   send this as the first message
  -v, --version         print the version
  -h, --help            print this help

Without a screen, for scripts:
  mokun -p <text>       answer once and exit, the same as mokun exec
  mokun exec --help     its options, --model and --mode among them

Other commands: doctor, replay, models, mcp, docs, images, agent, session, diagnostics
  mokun <command> --help lists the subcommands of one
`;

const VALUE_OPTIONS: ReadonlyMap<string, "resume" | "model" | "mode" | "prompt"> = new Map([
  ["-r", "resume"],
  ["--resume", "resume"],
  ["-m", "model"],
  ["--model", "model"],
  ["--mode", "mode"],
  ["--prompt", "prompt"]
]);
const MODES: readonly string[] = ["ask", "accept-edits", "full-auto", "plan"];

const failed = (message: string): StartRequest => ({ kind: "error", message });

/** The folder to open, or what is wrong with the name. */
function folderAt(name: string): { folder: string } | { message: string } {
  const folder = path.resolve(name);
  const found = statSync(folder, { throwIfNoEntry: false });
  if (!found) return { message: `There is no folder ${folder}` };
  if (!found.isDirectory()) return { message: `${folder} is a file, not a folder` };
  return { folder };
}

export function parseArgs(args: readonly string[], defaultFolder = "."): StartRequest {
  const values: Partial<Record<"resume" | "model" | "mode" | "prompt", string>> = {};
  const names: string[] = [];
  let continueLast = false;
  for (let at = 0; at < args.length; at += 1) {
    const [arg = "", inline] = splitInline(args[at]!);
    const option = VALUE_OPTIONS.get(arg);
    if (option) {
      const value = inline ?? args[(at += 1)];
      if (value === undefined) return failed(`${arg} needs a value`);
      values[option] = value;
    } else if (arg === "-h" || arg === "--help") return { kind: "help" };
    else if (arg === "-v" || arg === "--version") return { kind: "version" };
    else if (arg === "-c" || arg === "--continue") continueLast = true;
    else if (arg.startsWith("-")) return failed(`Unknown option ${arg}`);
    else names.push(arg);
  }
  if (names.length > 1) return failed(`One folder at a time; use --prompt "…" for a message`);
  if (continueLast && values.resume) return failed("Use --continue or --resume, not both");
  if (values.mode && !MODES.includes(values.mode)) {
    return failed(`--mode is one of ${MODES.join(", ")}`);
  }
  const place = folderAt(names[0] ?? defaultFolder);
  if ("message" in place) return failed(place.message);
  return { kind: "open", options: { ...values, folder: place.folder, continueLast } };
}

/** `--model=x` in its two parts. */
function splitInline(arg: string): [string, string?] {
  const at = arg.startsWith("--") ? arg.indexOf("=") : -1;
  return at < 0 ? [arg] : [arg.slice(0, at), arg.slice(at + 1)];
}
