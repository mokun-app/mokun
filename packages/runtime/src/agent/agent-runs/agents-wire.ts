import type {
  AgentDelivery,
  AgentMode,
  AgentModelRef,
  AgentNotify,
  AgentSessionMode
} from "../sub-agent/agent-definition-fields.js";
import type { AgentRunStatus } from "./run-policy.js";
import type { AgentTrustState } from "./agent-trust.js";
import type { AgentTriggerWire } from "./trigger-summary.js";
import type { PreflightProblem } from "./preflight.js";
import type { AgentRowStatus } from "../../display-catalog/agent-diagnostic-text-types.js";
import type { NotifyMode } from "../sub-agent/quiet-run.js";
import type { DidNotRun } from "./due-policy.js";

import type { AgentGrantSuggestionWire, AgentPendingWire } from "./agent-run-wire.js";

export type {
  AgentGrantSuggestionWire,
  AgentInboxFilter,
  AgentInboxRunWire,
  AgentNextRunWire,
  AgentPendingWire,
  AgentRunEndWire,
  AgentRunWire,
  AgentStatusEntryWire,
  AgentTriggerDiagnosticWire,
  AgentWaitingWire,
  AgentWouldDoWire,
  AgentsStatusWire,
  AgentsTrayWire
} from "./agent-run-wire.js";

export type AgentWriteScope = "project" | "user";

/**
 * The chat project an automation request addresses: an id, `null` for the
 * chats without a project (the shared chat space), absent for the project on screen.
 */
export type AgentHomeParam = string | null;

/** Why a save or a move was refused for the chosen home project; clients word the code. */
export type AgentHomeRefusal = "project_not_found" | "project_archived" | "project_design";

/** A grant rule with the words a person reads for it. */
export interface AgentGrantLabelWire {
  rule: string;
  label: string;
}

/**
 * A fact that stops an unattended start. The runtime words it: `text` in the
 * caller's language and `textShort` without a path or command; `code` and
 * `subject` are what a client branches on.
 */
export type AgentDiagnosticWire = PreflightProblem & { text?: string; textShort?: string };

/** A refused start: its problems, each worded (`text`); a code is never shown raw. */
export interface AgentRunBlockedWire {
  problems: Array<{ code: string; subject?: string; text?: string; textShort?: string }>;
}

/**
 * An occurrence that did not run and why. `code` is a preflight code
 * (`model_unreachable`, `needs_trust` …) or `missed`, `agent_busy`, `lane_busy`,
 * `start_failed`; `text` words it. `at` is epoch ms of the occurrence.
 */
export type AgentDidNotRunWire = DidNotRun & { text?: string; textShort?: string };

/** One agent as the Agents page shows it. */
export interface AgentSummaryWire {
  name: string;
  title: string;
  /**
   * Chat project the agent's runs live in, as the addressing key of the other methods (the
   * shared chat space's id for app-wide agents); "" in a code runtime. Clients that show or
   * choose the home read `homeProjectId`.
   */
  projectId: string;
  /** Home project: the chat project the run chats, instructions, MCP, skills and memory belong to; `null` = none (the chats without a project). */
  homeProjectId: string | null;
  homeProjectName: string | null;
  /**
   * The `@` handle also works in chats of other projects (the run still happens in the home
   * project). Today only an automation with no home project can be callable (scope `user`).
   */
  callable: boolean;
  description: string;
  /** The instructions (file body). */
  prompt: string;
  source: string;
  readOnly: boolean;
  path: string;
  tools?: string[];
  model?: AgentModelRef;
  /** Thinking level id the run chat uses; absent = the app setting. */
  thinking?: string;
  /** Each trigger with a one-line `summary` in the client's language (`locale` of the request). */
  triggers: AgentTriggerWire[];
  grants: string[];
  /** The same rules, in the order of `grants`, each with its label. */
  grantLabels: AgentGrantLabelWire[];
  /** Grant rule -> epoch ms of the latest run that used it; a grant no run used has no entry. */
  grantLastUsedAt?: Record<string, number>;
  /** Broader read rules the user's repeated allowed reads suggest; never for writes or deletions. */
  grantSuggestions?: AgentGrantSuggestionWire[];
  notify?: AgentNotify;
  /** Effective notification mode (the written one, else the default for its triggers). */
  notifyMode: NotifyMode;
  /** The agent's own pause; the global pause is `AgentsStatusWire.paused`. */
  paused: boolean;
  /** ISO time of the next scheduled run (earliest schedule trigger). */
  nextRunAt?: string;
  lastRun?: { sessionId: string; status: AgentRunStatus; startedAt: number };
  /** A run of this agent waits on the user right now. */
  waiting: boolean;
  /**
   * The one status the row shows (`agent-row-status.ts`); `statusLabel` is its
   * name in the caller's language. Clients never rank these facts themselves.
   */
  status: AgentRowStatus;
  statusLabel?: string;
  /** The latest occurrence that did not run, while no later run happened. */
  didNotRun?: AgentDidNotRunWire;
  /** Triggers that fired and wait to start (see `AgentStatusEntryWire.pending`). */
  pending?: AgentPendingWire[];
  /** `script` agents: the grants cover the command (`Bash(...)`); without it the script never runs. */
  scriptGranted?: boolean;
  /** Indices (into `triggers`) of `once` triggers that already fired. */
  doneTriggers?: number[];
  /** `same`: every run lands in one persistent run chat. */
  session: AgentSessionMode;
  deliver: AgentDelivery[];
  /** Skill ids every run loads; empty when none. */
  skills: string[];
  /** `script`: the run executes `script` without a model. */
  mode: AgentMode;
  script?: string;
  /** Name of the Ablauf (stored browser workflow) every run starts with; absent = none. */
  workflow?: string;
  /** What the last preflight found wrong; absent when it passed or never ran for this definition. */
  diagnostics?: AgentDiagnosticWire[];
  /**
   * Consent to the powers (grants, script, unattended triggers) of a project or
   * imported definition; absent when it holds none or is an app-wide agent.
   * Until `trusted`, its triggers do not fire, its grants are not applied and its script does not run.
   */
  trust?: AgentTrustState;
  /** Digest of the definition's powers: echo it to `trustAgentDefinition`. Always present, with or without `trust`. */
  trustDigest: string;
}

/** A code workspace whose own agents have schedule or folder triggers. */
export interface ScheduledWorkspaceWire {
  path: string;
  /** Some agent of the workspace has a trigger that can still fire: keep a code runtime alive. */
  keepAlive: boolean;
  /** ISO time of the earliest scheduled run of an agent that is not paused. */
  nextRunAt?: string;
}

/**
 * Which of the named workspaces to keep a code runtime alive for, most recent
 * first within `slots` (the pool size); `dropped` are the rest that qualify.
 */
export interface ScheduledWorkspacePlanWire {
  keep: string[];
  dropped: string[];
}
