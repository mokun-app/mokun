/** Notice and harness-block shapes of the store; `agent-state.ts` re-exports them. */
import type { HarnessNote, HarnessStopArgs, HarnessStopCode } from "./harness-stop-types.js";
import type { DisplayPhrase } from "./presentation-types.js";

/** What a still-open note says — what it is shown in another UI language from. */
export interface OpenWorkNote {
  items: Array<{ status: string; content: string }>;
  more: number;
}

/** What could not start, for a `start_failed` notice. */
export const START_FAILED_SOURCES = [
  "stream",
  "queued_message",
  "session_message",
  "side_task",
  "pull_request",
  "brief",
  "brief_files"
] as const;

export type StartFailedSource = (typeof START_FAILED_SOURCES)[number];

/** What failed before the provider's answer began, for a `provider_retry` notice. */
export type ProviderRetryFailure = "stream_dropped" | "rate_limited" | "not_serving";

/** A `turn_discarded` notice about a transport retry; the raw provider error stays out of it. */
export type TransportRetryDiscard =
  | {
      variant: "provider_retry";
      failure: ProviderRetryFailure;
      seconds: number;
      attempt: number;
      limit: number;
    }
  | { variant: "provider_wait_too_long"; seconds: number; maxSeconds: number };

/** The closed icon set of a failure notice; a client maps each to its own glyph. */
export type FailureIcon = "alert" | "offline" | "unloaded";

/**
 * What a client shows of a failure notice, as it is. The runtime adds these to
 * the args in the base language and renders them anew per UI language.
 */
export type FailureViewArgs = {
  title?: string;
  /** Absent when there is nothing readable beside the title. */
  summary?: string;
  icon?: FailureIcon;
};

/**
 * The args of every client-visible system notice, by its language-free kind
 * (kinds agreed with the clients). The notice text is rendered from kind + args by the
 * display catalog (`presentation/display-catalog/`): the stored text in the
 * base language, the wire text in each client's UI language — so the args must
 * carry everything the text says.
 */
export type NoticeArgsByKind = {
  /** `hooks`: the "- …" list of hooks that could not run. */
  hook_not_run: { hooks: string };
  hook_blocked_prompt: { reason?: string };
  hook_blocked_steer: { reason?: string };
  hook_message: { message: string };
  /** `count` hooks the project brings (or changed since the approval) do not run until the user approves them. */
  hooks_off: { count: number };
  skill_hook_consent: {
    skill: string;
    reason: "changed" | "unpinnable" | "failed";
    detail: string;
  };
  start_failed: FailureViewArgs & { source: StartFailedSource; detail: string };
  /** `copy`: the provider error as a display phrase ("title: detail"), when it is one. */
  run_failed: FailureViewArgs & {
    errorKind: string;
    detail: string;
    copy?: DisplayPhrase;
    /** Where the user fixes this failure (`ProviderFailureRemedy`); absent for a kind without one and in older stored notices. */
    remedy?: string;
  };
  /**
   * `reason`: call-site prose (`copy`: its catalog phrase); `retrying` / `withdrew`: the audit `code` of the gate;
   * `provider_retry` / `provider_wait_too_long`: a transport retry (`TransportRetryDiscard`).
   */
  turn_discarded:
    | { variant: "reason"; reason: string; copy?: DisplayPhrase }
    | TransportRetryDiscard
    | { variant: "retrying"; code: string }
    | { variant: "withdrew"; code?: string };
  resuming: Record<string, never>;
  /** A stored chat whose last run died with the process (crash marker found stale). */
  run_interrupted: Record<string, never>;
  /** The user pressed Stop while an answer was running. */
  run_stopped: Record<string, never>;
  compaction_no_history: Record<string, never>;
  compaction_busy: Record<string, never>;
  compaction_done: { compacted: boolean };
  compaction_failed: FailureViewArgs & { error: string };
  /** The divider row of a context bridge; its record is `StoreMessage.compaction`. */
  context_compacted: {
    status: "running" | "completed" | "failed";
    /** Model-history messages a completed bridge replaced; the title names them. */
    replacedMessages?: number;
  };
  session_restored: { session: string; messages: number };
  /** Closes the copied part of a forked code chat; `fromWorktree`: the chat it came from works in a worktree. */
  chat_forked: { fromWorktree: boolean };
  /** The chat's worktree was merged; the chat goes on in the project folder, which is on `base`. */
  worktree_merged: { branch: string; base: string };
  /** The chat's worktree ended without a merge; `branchKept`: `branch` still exists. */
  worktree_discarded: { branch: string; branchKept: boolean };
  /** `@name` / "Run now" started an agent run in its own chat; shown in the chat it was started from. */
  agent_started: { title: string; sessionId: string };
  /** A request this chat sent to another chat ended without a reply; `reason` is a `RunOutcome` or `ended`. */
  session_request_unanswered: { chat: string; reason: string };
  /** The chat that took this chat's request waits on the user; `reason` is `permission` or `answer`. */
  session_request_waiting: { chat: string; reason: string };
  /**
   * News on the pull request the chat looks after that nobody works on: it can be merged, it conflicts with
   * its base, it was merged or closed (the care ends), the user ended the care, or `checks` failed again
   * after a fix.
   */
  pull_request_care: {
    number: number;
    news: "ready" | "conflict" | "merged" | "closed" | "stopped" | "stuck";
    checks?: string;
  };
  /** The result of a script run (`mode: script`): the command, its exit code and the output tail. */
  agent_script_result: { command: string; exitCode: number; output: string };
  checkpoint_restored: {
    filesChanged: number;
    runs: number;
    conversationRewound: boolean;
    notRestored: number;
    /** "; "-joined files that could not be restored (present when `notRestored` > 0). */
    notRestoredFiles?: string;
    shellRan: boolean;
  };
  /** Files a rewind left alone because the user changed them later; `keptFiles` is "; "-joined. */
  checkpoint_kept: { keptFiles: string };
  /** Programs the undone part of the chat started and a rewind did not stop; `commands` is "; "-joined. */
  checkpoint_still_running: { commands: string };
  /** Commits made in the part of the conversation that was taken back. */
  checkpoint_commits_stay: { commits: string };
  command_unavailable: { command: string };
  mcp_prompt_unavailable: { command: string };
  mcp_prompt_failed: FailureViewArgs & { command: string; error: string };
  /** The pinned `oauth.callbackPort` of an MCP server was busy; sign-in used another port. */
  mcp_callback_port_busy: { server: string; port: number };
  /** A connector's stored sign-in cannot be used and no browser was opened; `reason` is an `McpSignInReason`. */
  mcp_sign_in_required: { server: string; reason: string };
  /** A damaged database file was moved to `movedTo`; `recovered` says a salvage became the new file. */
  database_set_aside: { database: string; movedTo: string; recovered: boolean };
  /** A database written by a newer Mokun opens read-only. */
  database_newer: { database: string; found: number; supported: number };
  /** A database migration did not complete; `backup` is the copy made before it, when there is one. */
  database_migration_failed: { database: string; error: string; backup?: string };
};

/** A harness-authored block inside an assistant answer. */
export type HarnessTextBlock =
  | { kind: "stop"; code: HarnessStopCode; args: HarnessStopArgs }
  | ({ kind: "note" } & HarnessNote)
  | ({ kind: "open_work" } & OpenWorkNote);

/** How a turn's answer ends: the stop code and the harness blocks it carries. */
export interface TurnEnding {
  stopCode?: HarnessStopCode;
  harnessBlocks?: HarnessTextBlock[];
}

/** Language-free kind of a client-visible system notice — clients decide on it, never on the text. */
export type NoticeKind = keyof NoticeArgsByKind;

/** Scalar notice args — the wire shape every client decodes (Mac `NoticeArgValue`). */
export type NoticeArgs = Record<string, string | number | boolean>;

/** Notice args that are display phrases; stored apart from `noticeArgs` (`noticePhrases`). */
export type NoticePhraseArgs = Record<string, DisplayPhrase>;
