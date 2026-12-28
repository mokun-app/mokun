/** `mokun` without a subcommand: the terminal client in the current folder. */

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** First words that are commands of this CLI; a folder of the same name is opened as `./docs`. */
const COMMANDS: ReadonlySet<string> = new Set([
  "agent",
  "diagnostics",
  "docs",
  "doctor",
  "exec",
  "gui",
  "hardening",
  "images",
  "mcp",
  "models",
  "replay",
  "runtime",
  "session"
]);

export const COMMAND_USAGE =
  "Run `mokun` to work in this folder, `mokun --help` for its options, or one of: `mokun exec <task>`, " +
  "`mokun doctor`, `mokun models list`, `mokun mcp status`, `mokun mcp`, `mokun images inspect <path>`, " +
  "`mokun docs status`, `mokun runtime ensure --workspace <dir>`.";

export type TerminalRequest = { kind: "client" } | { kind: "command"; args: string[] };

/** `-p` answers once without a screen, which is what `exec` does. */
export function terminalRequest(args: string[]): TerminalRequest {
  if (args[0] && COMMANDS.has(args[0])) return { kind: "command", args };
  const once = args.includes("-p") || args.includes("--print");
  return once ? { kind: "command", args: ["exec", ...args] } : { kind: "client" };
}

/** Beside `host-dist` in an app, in the workspace in a checkout. */
const PLACES = ["../tui-dist/main.mjs", "../../../apps/tui/dist/main.mjs"];

/** Resolves once the client has started; it reads the arguments and ends the process itself. */
export async function openTerminalClient(entry: string): Promise<void> {
  const found = PLACES.map((place) => new URL(place, entry)).find((url) =>
    existsSync(fileURLToPath(url))
  );
  if (!found) {
    throw new Error("The terminal client is missing here. In a checkout, run `npm run tui:build`.");
  }
  await import(found.href);
}
