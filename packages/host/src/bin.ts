#!/usr/bin/env node

import os from "node:os";
import path from "node:path";

import { DEFAULT_REQUEST_TIMEOUT_MS, getGlobalConfigDirFromEnv } from "@mokun/core";
import {
  CapabilityRegistry,
  ModelDiscoveryService,
  ModelSelectionStore,
  OpenAICompatibleGateway,
  configureConfigDirStores,
  unknownErrorMessage
} from "@mokun/runtime";
import { EXEC_USAGE, drainStream, parseExecArgs, runExec } from "./headless-exec.js";
import { runReplayCommand } from "./commands/replay.js";
import { runMcpBuildCommand, runMcpStatusCommand } from "./commands/mcp-onboarding.js";
import { runSessionExportCommand } from "./commands/session-export.js";
import { runDiagnosticsExportCommand } from "./commands/diagnostics-export.js";
import { runDesignMomentsCommand } from "./commands/design-moments.js";
import { runAgentExternalCommand } from "./commands/agent-external.js";
import {
  runDocsAddCommand,
  runDocsDetectCommand,
  runDocsPruneCommand,
  runDocsStatusCommand,
  runDocsSyncCommand
} from "./commands/docs.js";
import { runGuiRunCommand } from "./commands/gui-run.js";
import { runRuntimeCommand } from "./commands/runtime.js";
import { runImagesInspectCommand } from "./commands/images.js";
import { COMMAND_USAGE, openTerminalClient, terminalRequest } from "./commands/terminal-client.js";
import {
  runModelsCapabilitiesCommand,
  runModelsCurrentCommand,
  runModelsListCommand,
  runModelsSetDefaultCommand,
  type ModelCommandEnv
} from "./commands/models.js";

/**
 * Commands dispatched before provider/model construction — none may contact
 * LM Studio, MCP servers, browsers, or the network (safe replay reads
 * recordings; session and diagnostics export are local reads).
 */
async function dispatchStoreOnlyCommands(args: string[]): Promise<boolean> {
  if (args[0] === "replay") {
    process.exitCode = await runReplayCommand(args.slice(1));
    return true;
  }
  if (args[0] === "session" && args[1] === "export") {
    process.exitCode = runSessionExportCommand(args.slice(2));
    return true;
  }
  if (args[0] === "hardening" && args[1] === "design-moments") {
    process.exitCode = await runDesignMomentsCommand(args.slice(2));
    return true;
  }
  // `mokun agent run <name>` / `mokun agent list` address the running app.
  if (args[0] === "agent" && (args[1] === "list" || args[1] === "run")) {
    process.exitCode = await runAgentExternalCommand(args.slice(1));
    return true;
  }
  if (args[0] === "diagnostics" && args[1] === "export") {
    process.exitCode = await runDiagnosticsExportCommand(args.slice(2));
    return true;
  }
  return false;
}

/**
 * Commands that end the process themselves: they talk to the running app or run
 * the product boot, never the env-only gateway built in `main`.
 */
async function dispatchProcessCommands(args: string[]): Promise<void> {
  // Headless product run: provider, model and settings come from the same boot
  // as the GUI (`bootRuntime`), never from the env-only gateway.
  if (args[0] === "exec") {
    const parsed = parseExecArgs(args.slice(1));
    if ("error" in parsed) {
      console.error(`mokun exec: ${parsed.error}\n${EXEC_USAGE}`);
      process.exit(2);
    }
    const code = await runExec(parsed);
    // MCP children / lanes may keep handles open; the exit code is the contract.
    // Exit only once the result protocol has left the (async) stdout pipe.
    await drainStream();
    process.exit(code);
  }
  // `mokun mcp [serve]`: MCP server on stdio — it talks to the running app (or `mokun exec`), not a model.
  if (
    args[0] === "mcp" &&
    (args[1] === undefined || args[1] === "serve" || args[1].startsWith("-"))
  ) {
    const { runMcpServeCommand } = await import("./commands/mcp-serve.js");
    const code = await runMcpServeCommand(args.slice(args[1] === "serve" ? 2 : 1));
    await drainStream();
    process.exit(code);
  }
}

type CommandHandler = (args: string[]) => Promise<number>;

/** Subcommands that need the config dir and the env-only gateway, keyed by `<command> <subcommand>`. */
function buildCommandTable(configDir: string, env: ModelCommandEnv): Map<string, CommandHandler> {
  const mcpPaths = { configDir, workspaceRoot: process.cwd() };
  const printLines = async (lines: Promise<string[]>): Promise<number> => {
    for (const line of await lines) console.log(line);
    return 0;
  };
  return new Map<string, CommandHandler>([
    [
      "doctor",
      () => {
        console.log(`mokun doctor`);
        console.log(`platform: ${process.platform}`);
        console.log(`config dir: ${configDir}`);
        return Promise.resolve(0);
      }
    ],
    ["models list", () => runModelsListCommand(env)],
    ["models current", () => runModelsCurrentCommand(env)],
    ["models set-default", (args) => runModelsSetDefaultCommand(args.slice(2), env)],
    ["models capabilities", (args) => runModelsCapabilitiesCommand(args.slice(2), env)],
    ["mcp build", () => printLines(runMcpBuildCommand(mcpPaths))],
    ["mcp status", () => printLines(runMcpStatusCommand(mcpPaths))],
    ["images inspect", (args) => runImagesInspectCommand(args.slice(2), env)],
    ["docs detect", () => runDocsDetectCommand()],
    ["docs sync", (args) => runDocsSyncCommand(args.slice(2))],
    ["docs status", () => runDocsStatusCommand()],
    ["docs add", (args) => runDocsAddCommand(args.slice(2))],
    ["docs prune", (args) => runDocsPruneCommand(args.slice(2))],
    ["gui run", (args) => runGuiRunCommand(args, configDir)],
    ["runtime ensure", (args) => runRuntimeCommand(args)],
    ["runtime serve", (args) => runRuntimeCommand(args)]
  ]);
}

async function main(): Promise<void> {
  const request = terminalRequest(process.argv.slice(2));
  if (request.kind === "client") return openTerminalClient(import.meta.url);
  const { args } = request;
  if (await dispatchStoreOnlyCommands(args)) return;
  await dispatchProcessCommands(args);
  const configDir = getGlobalConfigDirFromEnv({ homeDir: os.homedir() });
  configureConfigDirStores(configDir);
  const gateway = new OpenAICompatibleGateway({
    baseUrl: process.env.MOKUN_BASE_URL ?? "http://localhost:1234/v1",
    apiKey: process.env.MOKUN_API_KEY ?? "lm-studio",
    requestTimeoutMs: Number(process.env.MOKUN_REQUEST_TIMEOUT_MS ?? DEFAULT_REQUEST_TIMEOUT_MS)
  });
  const env: ModelCommandEnv = {
    selectionStore: new ModelSelectionStore(
      path.join(configDir, "model-selection.json"),
      process.env.MOKUN_DEFAULT_MODEL ?? ""
    ),
    modelDiscovery: ModelDiscoveryService.forGateway(gateway),
    capabilityRegistry: new CapabilityRegistry()
  };

  const handler = buildCommandTable(configDir, env).get(
    args[0] === "doctor" ? "doctor" : `${args[0]} ${args[1]}`
  );
  if (handler) {
    const code = await handler(args);
    if (code !== 0) process.exitCode = code;
    return;
  }

  console.error(`mokun: no command "${args.slice(0, 2).join(" ")}"\n${COMMAND_USAGE}`);
  process.exitCode = 2;
}

main().catch(async (error: unknown) => {
  const message = unknownErrorMessage(error, "Unknown CLI error");
  console.error(`mokun error: ${message}`);
  // A failed `gui run` boot leaves workers and watchers that would hold the process, and the app
  // would wait for its ready line until the cap.
  await Promise.all([drainStream(), drainStream(process.stderr)]);
  process.exit(1);
});
