// The subcommands of `mokun`: one table that both dispatches a command line and
// lists what a group offers.

import os from "node:os";

import { getGlobalConfigDirFromEnv } from "@mokun/core";
import { configureConfigDirStores } from "@mokun/runtime";

import { runAgentExternalCommand } from "./agent-external.js";
import { runDesignMomentsCommand } from "./design-moments.js";
import { runDiagnosticsExportCommand } from "./diagnostics-export.js";
import {
  runDocsAddCommand,
  runDocsDetectCommand,
  runDocsPruneCommand,
  runDocsStatusCommand,
  runDocsSyncCommand
} from "./docs.js";
import { runGuiRunCommand } from "./gui-run.js";
import { runImagesInspectCommand } from "./images.js";
import { runMcpBuildCommand, runMcpStatusCommand } from "./mcp-onboarding.js";
import { openModelCommandEnv, type ModelCommandEnv } from "./model-env.js";
import {
  runModelsCapabilitiesCommand,
  runModelsCurrentCommand,
  runModelsListCommand,
  runModelsSetDefaultCommand
} from "./models.js";
import { runRuntimeCommand } from "./runtime.js";
import { runSessionExportCommand } from "./session-export.js";

export interface Command {
  /** What follows `mokun` in the group's listing. */
  usage: string;
  /** `args` = the full command line after `mokun`; answers the exit code. */
  run: (args: string[]) => Promise<number>;
}

function configDir(): string {
  const dir = getGlobalConfigDirFromEnv({ homeDir: os.homedir() });
  configureConfigDirStores(dir);
  return dir;
}

const withModels =
  (run: (args: string[], env: ModelCommandEnv) => Promise<number>) =>
  async (args: string[]): Promise<number> =>
    run(args.slice(2), await openModelCommandEnv(configDir()));

async function printLines(lines: Promise<string[]>): Promise<number> {
  for (const line of await lines) console.log(line);
  return 0;
}

const mcpPaths = () => ({ configDir: configDir(), workspaceRoot: process.cwd() });

async function serveMcp(args: string[]): Promise<number> {
  const { runMcpServeCommand } = await import("./mcp-serve.js");
  return runMcpServeCommand(args.slice(args[1] === "serve" ? 2 : 1));
}

function command(usage: string, run: Command["run"]): [string, Command] {
  const [group, sub] = usage.split(" ");
  return [`${group} ${sub}`, { usage, run }];
}

/** Keyed by `<group> <subcommand>`. None of them runs a model turn. */
export const COMMANDS: ReadonlyMap<string, Command> = new Map([
  command("agent list [--project <id>] [--json]", (a) => runAgentExternalCommand(a.slice(1))),
  command("agent run <name> [--project <id>] [--text <text>]", (a) =>
    runAgentExternalCommand(a.slice(1))
  ),
  command("diagnostics export [--out <dir>] [--since-hours <n>]", (a) =>
    runDiagnosticsExportCommand(a.slice(2))
  ),
  command("docs detect", () => runDocsDetectCommand()),
  command("docs sync [<tech>@<version>]", (a) => runDocsSyncCommand(a.slice(2))),
  command("docs status", () => runDocsStatusCommand()),
  command("docs add <tech>@<version>", (a) => runDocsAddCommand(a.slice(2))),
  command("docs prune [--keep=<n>]", (a) => runDocsPruneCommand(a.slice(2))),
  command("gui run [--workspace <dir>] [--port <n>] [--companion]", (a) =>
    runGuiRunCommand(a, configDir())
  ),
  command("hardening design-moments [--traces <dir>] [--since-hours <n>] [--json]", (a) =>
    runDesignMomentsCommand(a.slice(2))
  ),
  command("images inspect <path> [--model <model>]", withModels(runImagesInspectCommand)),
  command("mcp serve   (also plain `mokun mcp`): MCP server on stdio for other agents", serveMcp),
  command("mcp status", () => printLines(runMcpStatusCommand(mcpPaths()))),
  command("mcp build", () => printLines(runMcpBuildCommand(mcpPaths()))),
  command(
    "models list",
    withModels((_, env) => runModelsListCommand(env))
  ),
  command(
    "models current",
    withModels((_, env) => runModelsCurrentCommand(env))
  ),
  command("models set-default <model>", withModels(runModelsSetDefaultCommand)),
  command("models capabilities <model>", withModels(runModelsCapabilitiesCommand)),
  command("runtime ensure --workspace <folder> [--mode code|chat]", (a) => runRuntimeCommand(a)),
  command("runtime serve --workspace <folder>", (a) => runRuntimeCommand(a)),
  command("session export <sessionId|--all> [--out <dir>] [--with-traces]", (a) =>
    Promise.resolve(runSessionExportCommand(a.slice(2)))
  )
]);

export type Resolution =
  { kind: "run"; key: string; command: Command } | { kind: "usage"; text: string; code: 0 | 2 };

function groupUsage(group: string): string[] {
  return [...COMMANDS]
    .filter(([key]) => key.startsWith(`${group} `))
    .map(([, entry]) => `  mokun ${entry.usage}`);
}

/** What a command line that names a group means; `undefined` when it names none. */
export function resolveCommand(args: readonly string[]): Resolution | undefined {
  const [group = "", sub] = args;
  const lines = groupUsage(group);
  if (lines.length === 0) return undefined;
  const listing = [`Usage: mokun ${group} <subcommand>`, "", ...lines].join("\n");
  if (args.slice(1, 3).some((arg) => arg === "--help" || arg === "-h")) {
    return { kind: "usage", text: listing, code: 0 };
  }
  // An agent's `claude mcp add mokun -- mokun mcp` names no subcommand.
  const serves = group === "mcp" && (sub === undefined || sub.startsWith("-"));
  const key = serves ? "mcp serve" : `${group} ${sub}`;
  const found = COMMANDS.get(key);
  if (found) return { kind: "run", key, command: found };
  const problem = sub ? `no subcommand "${sub}"` : "name a subcommand";
  return { kind: "usage", text: `mokun ${group}: ${problem}\n${listing}`, code: 2 };
}
