// What a start of an agent run is asked for and how it answers.
import type { AgentCatalogEntry } from "../sub-agent/agent-definitions.js";
import type { AgentProject } from "./agent-catalog.js";
import type { AgentRunStartKind, StartWaitReason } from "./run-policy.js";
import type { PreflightProblem } from "./preflight.js";
import type { RunPullRequest } from "./pull-request-run.js";
import type { RunChatScope, RunChatHost } from "./run-host-views.js";
import type { PreflightHost } from "./agent-preflight.js";

export interface AgentRunRequest {
  entry: AgentCatalogEntry;
  /** The project the request came from (project agents run here). */
  project: AgentProject;
  kind: AgentRunStartKind;
  /** What the user typed after `@name`. */
  extraText?: string;
  /** New files of a folder trigger. */
  files?: readonly string[];
  /** The pull request a pull request trigger starts the run for; it gets a worktree with its state. */
  pullRequest?: RunPullRequest;
  /** ISO time of the occurrence a schedule run is made for. */
  scheduledFor?: string;
  /** Admitted attachment ids (attachment plane) handed to the run's first message. */
  attachments?: readonly string[];
  /** Folders this run may read without asking (the folder trigger's own). */
  readFolders?: readonly string[];
  /** A watched preview: write- and delete-class tools are simulated (`agent-dry-run.ts`). */
  dryRun?: boolean;
}

export type AgentRunStart =
  | { status: "started"; sessionId: string }
  /** An unattended start that waits its turn: the due occurrence stays and records nothing. */
  | { status: "deferred"; reason: StartWaitReason; blockedBy: string }
  /** The preflight failed; `reason` is the ledger's `code:subject` list, `problems` the facts behind it. */
  | { status: "blocked"; reason: string; problems: PreflightProblem[] }
  /** The agent belongs to the chat runtime; this code runtime never runs it. */
  | { status: "refused"; code: "wrong_runtime" };

/** What a start reads of its host: the preflight's host, the run chat's, and the workspace boundary gate. */
export interface LaunchHost<S extends RunChatScope = RunChatScope>
  extends Omit<PreflightHost, "sessionHost">, RunChatHost<S> {
  ensureWorkspaceBoundaryReady(): Promise<unknown>;
}
