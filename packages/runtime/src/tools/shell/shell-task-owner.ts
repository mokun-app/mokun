/**
 * Who a model-started shell task belongs to.
 *
 * Shell managers are process-global per workspace root, so "every running
 * task in this root" mixes earlier submits, other chats on the same project,
 * sub-agents and the user's inspector terminal. Harness decisions that act on
 * background work (the final-answer hold, the wait escalation, settle notices)
 * must only see work THIS orchestrator started — and the answer hold only work
 * started in THIS submit. Cancel acts on a wider set: what this orchestrator's
 * model OR its sub-agents are running in the foreground, never the user's terminal.
 *
 * The owner is ambient (AsyncLocalStorage) because tool execution reaches the
 * shell handler through shared executor closures that sub-agents reuse; the
 * run loop opens the scope for its submit and the sub-agent spawn phase opens
 * a sub-agent scope (`subAgentShellTaskOwner`) whose `orchestrator` is a fresh
 * identity, so a sub-agent's tasks never count as the parent's for gates and
 * notices — only `spawnedBy` ties them back for cancel.
 */

import { AsyncLocalStorage } from "node:async_hooks";

export interface ShellTaskOwner {
  /** The orchestrator instance (stable across submits of one conversation). */
  readonly orchestrator: object;
  /**
   * The conversation this model work belongs to. Also read by work that is
   * not a shell task but must find its chat from inside the run (an MCP
   * server's input request fulfilled within the tool call — `mcp-elicitation.ts`).
   */
  readonly sessionId?: string;
  /** Fresh identity per submit. */
  readonly submit: object;
  /** Sub-agent scopes only: the root orchestrator that spawned the sub-agent. */
  readonly spawnedBy?: object;
  /**
   * Sub-agent scopes only: which agent is working. Read by the planes that
   * must say who acted — the permission dialog ("requested by Glyph") and the
   * permission trace rows.
   */
  readonly subAgent?: { readonly id: string; readonly name: string };
}

const ownerScope = new AsyncLocalStorage<ShellTaskOwner | null>();

/** Run `fn` with `owner` stamped on every shell task the model starts inside it. */
export function runWithShellTaskOwner<T>(owner: ShellTaskOwner | null, fn: () => T): T {
  return ownerScope.run(owner, fn);
}

export function currentShellTaskOwner(): ShellTaskOwner | undefined {
  return ownerScope.getStore() ?? undefined;
}

/**
 * Owner for a sub-agent spawn batch opened inside `parent`'s scope: a fresh
 * orchestrator identity (gates and settle notices never see it as the
 * parent's) that still records the root orchestrator for cancel.
 */
export function subAgentShellTaskOwner(parent: ShellTaskOwner | undefined): ShellTaskOwner | null {
  if (!parent) return null;
  return {
    orchestrator: {},
    submit: {},
    spawnedBy: parent.spawnedBy ?? parent.orchestrator,
    ...(parent.sessionId ? { sessionId: parent.sessionId } : {})
  };
}

/**
 * Model work of `orchestrator`: tasks its model started (any submit) or its
 * sub-agents started. The user's inspector terminal and other chats' tasks
 * never match.
 */
export function isShellTaskOwnedBy(
  task: { readonly origin: string; readonly owner?: ShellTaskOwner },
  orchestrator: object
): boolean {
  if (task.origin === "inspector" || !task.owner) return false;
  return task.owner.orchestrator === orchestrator || task.owner.spawnedBy === orchestrator;
}

/** Model work (own or a sub-agent's) of one conversation; never the user's inspector terminal. */
export function isShellTaskOfSession(
  task: { readonly origin: string; readonly owner?: ShellTaskOwner },
  sessionId: string
): boolean {
  return task.origin !== "inspector" && task.owner?.sessionId === sessionId;
}

/** The sub-agent doing the current model work, if any. */
export function currentSubAgentWorker(): { id: string; name: string } | undefined {
  return ownerScope.getStore()?.subAgent;
}

/**
 * Run one sub-agent's work inside its batch scope, naming the agent. Without a
 * batch scope (no owning submit) the agent is still named for its permission
 * asks and traces.
 */
export function runAsSubAgentWorker<T>(agent: { id: string; name: string }, fn: () => T): T {
  const parent = ownerScope.getStore();
  const owner: ShellTaskOwner = parent
    ? { ...parent, subAgent: agent }
    : { orchestrator: {}, submit: {}, subAgent: agent };
  return ownerScope.run(owner, fn);
}
