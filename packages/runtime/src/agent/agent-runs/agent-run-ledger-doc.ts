// ── Agent run ledger record ─────────────────────────────────────────────────
// The shape of one run as the ledger stores and hands it out.
import type { AgentDiagnosticWire } from "../../ipc/protocol/agents.js";
import type { AgentRunRecord } from "./run-policy.js";
import type { AgentWouldDoWire } from "../../ipc/protocol/agent-run-wire.js";
import type { NotifyMode } from "./quiet-run.js";

export interface LedgerRun extends AgentRunRecord {
  /** Root of the chat project the run lives in (the shared chat space for app-wide agents). */
  projectRoot: string;
  /** ISO time of the occurrence a schedule run was made for. */
  scheduledFor?: string;
  /** The agent's notification mode when the run started. */
  notifyMode?: NotifyMode;
  /** Process that owns the run (another runtime of the app shares the ledger). */
  pid?: number;
  /** Start time (epoch ms) of that process; a reused pid has another one. */
  pidStartedAt?: number;
  /** Epoch ms of the latest change to this record. */
  updatedAt?: number;
  /** A `blocked` run: what the preflight found, and the definition fingerprint it found it under. */
  problems?: AgentDiagnosticWire[];
  blockedKey?: string;
  /** Library ref of the Markdown file the answer was delivered to. */
  deliveredFile?: string;
  /** Session grants that allowed a call of this run (rule text, first use order). */
  usedGrants?: string[];
  /** A dry run: its write- and delete-class tools were not run. */
  dryRun?: boolean;
  wouldDo?: AgentWouldDoWire[];
  /** Rules that cover what a dry run used and the agent's grants do not. */
  neededGrants?: string[];
  /** A `skipped` record stands for this many consecutive identical skips (absent = 1). */
  skipCount?: number;
  /** The run waits in its chat's composer queue behind a busy turn; this is that queue item. */
  queuedItemId?: string | undefined;
}
