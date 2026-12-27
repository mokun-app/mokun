/**
 * Preflight of an unattended agent start: the facts a run needs (a reachable
 * model, the MCP servers its tools and grants name, the folders its triggers
 * watch) judged in one place. Adapters gather the facts; this decides. A
 * problem is a language-free code plus its subject; `diagnostic-text.ts` words
 * it for the wire, and the ledger stores only the code and subject.
 */

import { createHash } from "node:crypto";

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { parseMcpServerId } from "../../tools/mcp-tool-names.js";
import type { ModelProblemCode } from "../../provider/model-reachability.js";

export type PreflightCode =
  | ModelProblemCode
  | "mcp_not_connected"
  | "script_not_granted"
  | "needs_trust"
  | "folder_missing"
  | "folder_unreadable";

export interface PreflightProblem {
  code: PreflightCode;
  /** The model id, MCP server or folder path the problem is about. */
  subject: string;
}

export interface PreflightFacts {
  /** The definition's powers wait for the user's consent (`agent-trust.ts`); subject = agent name. */
  needsTrust?: string;
  /** Absent for a script agent: it makes no model call. */
  model?: { subject: string; problem?: ModelProblemCode };
  /** A script agent's command and whether its grants cover it. */
  script?: { command: string; granted: boolean };
  /** MCP servers the agent names, as the tool or grant spells them. */
  mcpServers: readonly string[];
  /** Servers that are connected right now, as the MCP owner names them. */
  mcpConnected: readonly string[];
  folders: ReadonlyArray<{ path: string; state: "ok" | "missing" | "unreadable" }>;
}

/**
 * Problems that pass by themselves (a network that is not up yet, a server or
 * volume still connecting). Everything else waits for the user to change the
 * configuration. The one place that says which is which.
 */
const TRANSIENT_CODES: ReadonlySet<PreflightCode> = new Set([
  "model_unreachable",
  "mcp_not_connected",
  "folder_missing"
]);

/** Every problem is one that can pass on its own (and there is at least one). */
export function problemsAreTransient(problems: readonly PreflightProblem[]): boolean {
  return problems.length > 0 && problems.every((p) => TRANSIENT_CODES.has(p.code));
}

/** `Linear-Beta` / `linear_beta` name one server. */
function serverKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** MCP servers an agent's `tools` (`mcp_<server>_<tool>`) and `grants` (`mcp__<server>…`) name. */
export function mcpServersOf(entry: {
  tools?: readonly string[];
  grants?: readonly string[];
}): string[] {
  const servers = new Map<string, string>();
  const add = (name: string | undefined) => {
    if (name && !servers.has(serverKey(name))) servers.set(serverKey(name), name);
  };
  for (const tool of entry.tools ?? []) add(parseMcpServerId(tool) ?? undefined);
  for (const grant of entry.grants ?? []) {
    add(parsePermissionRule(grant, "allow", "session")?.mcpServer);
  }
  return [...servers.values()];
}

export function evaluatePreflight(facts: PreflightFacts): PreflightProblem[] {
  const problems: PreflightProblem[] = [];
  if (facts.needsTrust) problems.push({ code: "needs_trust", subject: facts.needsTrust });
  if (facts.script && !facts.script.granted) {
    problems.push({ code: "script_not_granted", subject: facts.script.command });
  }
  if (facts.model?.problem) {
    problems.push({ code: facts.model.problem, subject: facts.model.subject });
  }
  const connected = new Set(facts.mcpConnected.map(serverKey));
  for (const server of facts.mcpServers) {
    if (!connected.has(serverKey(server)))
      problems.push({ code: "mcp_not_connected", subject: server });
  }
  for (const folder of facts.folders) {
    if (folder.state === "missing") problems.push({ code: "folder_missing", subject: folder.path });
    if (folder.state === "unreadable") {
      problems.push({ code: "folder_unreadable", subject: folder.path });
    }
  }
  return problems;
}

/** The ledger `error` of a blocked run: every problem as `code:subject`. */
export function blockedReason(problems: readonly PreflightProblem[]): string {
  return problems.map((p) => `${p.code}:${p.subject}`).join("; ");
}

/**
 * The problems a `blockedReason` names, when every one of them passes by itself; else empty. A
 * subject may hold `;` or `:`, so only a `; ` before a known code ends a problem.
 */
export function transientProblemsOf(reason: string): PreflightProblem[] {
  const codes = [...TRANSIENT_CODES].join("|");
  const problems: PreflightProblem[] = [];
  for (const part of reason.split(new RegExp(`; (?=(?:${codes}):)`, "u"))) {
    const colon = part.indexOf(":");
    const code = part.slice(0, colon) as PreflightCode;
    if (colon < 0 || !TRANSIENT_CODES.has(code)) return [];
    problems.push({ code, subject: part.slice(colon + 1) });
  }
  return problems;
}

/**
 * What a definition says that a start depends on. A blocked agent is reported
 * once per key: the same problems under the same key are not news.
 */
export function agentConfigKey(entry: {
  prompt: string;
  model?: unknown;
  tools?: unknown;
  triggers?: unknown;
  grants?: unknown;
  session?: unknown;
  deliver?: unknown;
  mode?: unknown;
  script?: unknown;
}): string {
  const material = JSON.stringify([
    entry.prompt,
    entry.model,
    entry.tools,
    entry.triggers,
    entry.grants,
    entry.session,
    entry.deliver,
    entry.mode,
    entry.script
  ]);
  return createHash("sha1").update(material).digest("hex").slice(0, 16);
}
