#!/usr/bin/env node

import os from "node:os";

import { getGlobalConfigDirFromEnv } from "@mokun/core";
import { unknownErrorMessage } from "@mokun/runtime";
import { EXEC_USAGE, parseExecArgs } from "./headless-exec-args.js";
import { drainStream, runExec } from "./headless-exec.js";
import { inputSource, promptWithInput, readPipedInput } from "./headless-exec-stdin.js";
import { resolveCommand } from "./commands/command-table.js";
import { runReplayCommand } from "./commands/replay.js";
import { COMMAND_USAGE, openTerminalClient, terminalRequest } from "./commands/terminal-client.js";

/** Leaves once both pipes took everything: children and lanes may keep handles open. */
async function exitWith(code: number): Promise<never> {
  await Promise.all([drainStream(), drainStream(process.stderr)]);
  process.exit(code);
}

/** A usage error; stdin may still be open, which would hold the process. */
async function refuseExec(problem: string): Promise<void> {
  console.error(`mokun exec: ${problem}`);
  await exitWith(2);
}

/**
 * Headless product run: provider, model and settings come from the same boot
 * as the GUI (`bootRuntime`).
 */
async function runExecCommand(args: string[]): Promise<void> {
  const parsed = parseExecArgs(args);
  if ("help" in parsed) {
    process.stdout.write(EXEC_USAGE);
    return;
  }
  if ("error" in parsed) return refuseExec(`${parsed.error}\n${EXEC_USAGE}`);
  const piped = await readPipedInput({ source: inputSource() });
  if (typeof piped !== "string") return refuseExec(piped.error);
  const prompt = promptWithInput(parsed.prompt, piped);
  if (!prompt) return refuseExec(`a prompt is required\n${EXEC_USAGE}`);
  // The exit code is the contract.
  await exitWith(await runExec({ ...parsed, prompt }));
}

async function main(): Promise<void> {
  const request = terminalRequest(process.argv.slice(2));
  if (request.kind === "client") return openTerminalClient(import.meta.url);
  const { args } = request;
  if (args[0] === "exec") return runExecCommand(args.slice(1));
  if (args[0] === "replay") {
    process.exitCode = await runReplayCommand(args.slice(1));
    return;
  }
  if (args[0] === "doctor") {
    console.log(`mokun doctor`);
    console.log(`platform: ${process.platform}`);
    console.log(`config dir: ${getGlobalConfigDirFromEnv({ homeDir: os.homedir() })}`);
    return;
  }

  const resolved = resolveCommand(args);
  if (!resolved) {
    console.error(`mokun: no command "${args.slice(0, 2).join(" ")}"\n${COMMAND_USAGE}`);
    process.exitCode = 2;
    return;
  }
  if (resolved.kind === "usage") {
    if (resolved.code === 0) console.log(resolved.text);
    else console.error(resolved.text);
    process.exitCode = resolved.code;
    return;
  }
  const code = await resolved.command.run(args);
  // The MCP server ends with its client; the other commands drain their own handles.
  if (resolved.key === "mcp serve") await exitWith(code);
  if (code !== 0) process.exitCode = code;
}

main().catch(async (error: unknown) => {
  const message = unknownErrorMessage(error, "Unknown CLI error");
  console.error(`mokun error: ${message}`);
  // A failed `gui run` boot leaves workers and watchers that would hold the process, and the app
  // would wait for its ready line until the cap.
  await exitWith(1);
});
