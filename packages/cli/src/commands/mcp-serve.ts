// `mokun mcp` — Mokun as an MCP server on stdio for other agents (Claude
// Code, Cursor, Codex). The tools live in the runtime (`mokun-mcp-server/`);
// this wires the host: running runtimes from their leases (0600 files with
// port + token, `gui/lockfile.ts` — no new listener, no second discovery
// file), the headless run (`mokun exec` child), the memory database and the
// chat-project names. stdout is the JSON-RPC channel: every log goes to stderr.
import os from "node:os";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";
import {
  MokunMcpBackend,
  searchMemoriesReadOnly,
  serveMokunMcpStdio,
  type LiveRuntimeEndpoint
} from "@mokun/runtime";

import { classifyChatSession } from "../gui/chat-project-context.js";
import { listLiveRuntimeLeases } from "../gui/lease.js";
import { hashWorkspace } from "../gui/lockfile.js";
import { probeIncumbentHealth } from "../gui/lockfile-reaper.js";
import { routeConsoleToStderr } from "../headless-exec.js";
import { createExecTaskRunner } from "./mcp-run-task.js";

export const MCP_SERVE_USAGE =
  "Usage: mokun mcp [serve]   — MCP server on stdio (add it to an agent, e.g. `claude mcp add mokun -- mokun mcp`)";

/** Leases whose runtime answers an authenticated /health with our protocol. */
async function discoverLiveRuntimes(): Promise<LiveRuntimeEndpoint[]> {
  const leases = listLiveRuntimeLeases();
  const healthy = await Promise.all(
    leases.map(async (lease) => {
      const probe = await probeIncumbentHealth({ port: lease.port, authToken: lease.token });
      if (!probe.compatible) {
        console.error(
          `[mokun mcp] runtime on port ${lease.port} skipped: ${probe.reason ?? "unhealthy"}`
        );
        return null;
      }
      return lease;
    })
  );
  return healthy.filter((lease): lease is LiveRuntimeEndpoint => lease !== null);
}

export function createHostBackend(configDir: string): MokunMcpBackend {
  // Memory scopes are keyed like the GUI's (`ctx.workspaceHash`): the chat space, a project folder.
  const chatWorkspace = path.join(configDir, "Chat Workspace");
  return new MokunMcpBackend({
    discoverRuntimes: discoverLiveRuntimes,
    hashWorkspace,
    describeProject: (workspaceRoot) =>
      workspaceRoot ? classifyChatSession(workspaceRoot, configDir).projectName : undefined,
    runTask: createExecTaskRunner(),
    searchMemory: ({ query, workspace, maxResults }) =>
      Promise.resolve(
        searchMemoriesReadOnly({
          dbPath: path.join(configDir, "memories.db"),
          workspaceHashes: [hashWorkspace(workspace ?? chatWorkspace)],
          query,
          maxResults
        })
      )
  });
}

export async function runMcpServeCommand(args: readonly string[]): Promise<number> {
  if (args.some((arg) => arg === "--help" || arg === "-h")) {
    console.error(MCP_SERVE_USAGE);
    return 0;
  }
  routeConsoleToStderr();
  const configDir = getGlobalConfigDirFromEnv({ homeDir: os.homedir() });
  const backend = createHostBackend(configDir);
  await new Promise<void>((resolve) => {
    const handle = serveMokunMcpStdio(backend, {
      onerror: (error) => console.error(`[mokun mcp] ${error.message}`)
    });
    // The client closing stdin ends the session.
    process.stdin.once("end", () => {
      void handle.close().finally(resolve);
    });
    process.stdin.once("close", resolve);
  });
  return 0;
}
