// `mokun agent run <name>` / `mokun agent list` — start or list the agents of
// the RUNNING app. Same door as `mokun mcp`: the runtime's lease (port + token)
// and its authenticated IPC (`LiveRuntimeClient`); no listener of its own.
// A run started here is an `external` run: it keeps the normal approvals and
// is marked as started from outside in the Results inbox.
import { LiveRuntimeClient, unknownErrorMessage, type AgentSummaryWire } from "@mokun/runtime";

import { listLiveRuntimeLeases } from "../gui/lease.js";
import { probeIncumbentHealth } from "../gui/lockfile-reaper.js";

export const AGENT_EXTERNAL_USAGE = [
  "Usage: mokun agent run <name> [--project <id>] [--text <text>]",
  "       mokun agent list [--project <id>] [--json]"
].join("\n");

export const EXIT = { ok: 0, failed: 1, usage: 2, noApp: 3 } as const;

export type AgentExternalArgs =
  | { command: "run"; name: string; projectId?: string; text?: string }
  | { command: "list"; projectId?: string; json: boolean };

export function parseAgentExternalArgs(
  args: readonly string[]
): AgentExternalArgs | { error: string } {
  const [command, ...rest] = args;
  const flags = new Map<string, string | true>();
  const positional: string[] = [];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i]!;
    if (arg === "--json") flags.set("json", true);
    else if (arg === "--project" || arg === "--text") {
      const value = rest[i + 1];
      if (value === undefined) return { error: `${arg} needs a value` };
      flags.set(arg.slice(2), value);
      i += 1;
    } else if (arg.startsWith("--")) return { error: `unknown option ${arg}` };
    else positional.push(arg);
  }
  const projectId =
    typeof flags.get("project") === "string" ? (flags.get("project") as string) : undefined;
  if (command === "list") {
    if (positional.length > 0) return { error: "list takes no arguments" };
    return { command, ...(projectId ? { projectId } : {}), json: flags.has("json") };
  }
  if (command === "run") {
    if (positional.length !== 1) return { error: "run needs exactly one agent name" };
    const text = typeof flags.get("text") === "string" ? (flags.get("text") as string) : undefined;
    return {
      command,
      name: positional[0]!,
      ...(projectId ? { projectId } : {}),
      ...(text ? { text } : {})
    };
  }
  return { error: "expected run or list" };
}

/** The chat-mode runtime that answers: agents live in the chat spaces. */
async function findChatRuntime(): Promise<LiveRuntimeClient | null> {
  for (const lease of listLiveRuntimeLeases()) {
    if (lease.mode === "code") continue;
    const probe = await probeIncumbentHealth({ port: lease.port, authToken: lease.token });
    if (probe.compatible) return new LiveRuntimeClient(lease);
  }
  return null;
}

function line(agent: AgentSummaryWire): string {
  return [agent.name, agent.title, agent.paused ? "paused" : ""].filter(Boolean).join("\t");
}

export async function runAgentExternalCommand(
  args: readonly string[],
  io: { log(text: string): void; error(text: string): void } = {
    log: (t) => console.log(t),
    error: (t) => console.error(t)
  },
  connect: () => Promise<Pick<LiveRuntimeClient, "action"> | null> = findChatRuntime
): Promise<number> {
  const parsed = parseAgentExternalArgs(args);
  if ("error" in parsed) {
    io.error(`mokun agent: ${parsed.error}\n${AGENT_EXTERNAL_USAGE}`);
    return EXIT.usage;
  }
  const client = await connect();
  if (!client) {
    io.error("mokun agent: no running Mokun app found. Start the app first.");
    return EXIT.noApp;
  }
  try {
    if (parsed.command === "list") {
      const result = await client.action<{
        success: boolean;
        agents?: AgentSummaryWire[];
        error?: string;
      }>("listAgents", parsed.projectId ? { projectId: parsed.projectId } : undefined);
      if (!result.success) throw new Error(result.error ?? "listAgents failed");
      const agents = result.agents ?? [];
      io.log(
        parsed.json
          ? JSON.stringify(agents.map((a) => ({ name: a.name, title: a.title, paused: a.paused })))
          : agents.map(line).join("\n")
      );
      return EXIT.ok;
    }
    const result = await client.action<{ success: boolean; sessionId?: string; error?: string }>(
      "runAgent",
      {
        name: parsed.name,
        external: true,
        ...(parsed.projectId ? { projectId: parsed.projectId } : {}),
        ...(parsed.text ? { extraText: parsed.text } : {})
      }
    );
    if (!result.success) throw new Error(result.error ?? "the agent did not start");
    io.log(result.sessionId ?? "");
    return EXIT.ok;
  } catch (error) {
    io.error(`mokun agent: ${unknownErrorMessage(error)}`);
    return EXIT.failed;
  }
}
