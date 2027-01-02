/**
 * Notice texts in the base language — the stored text of every notice, byte for
 * byte what clients without a UI language have always received.
 */

import { displayInline } from "../utils/skill-hook-display.js";
import type { StartFailedSource } from "../contracts/notice-types.js";
import {
  checkpointParts,
  compactedCount,
  consentParts,
  discardParts,
  migrationFailedParts,
  newerDatabaseParts,
  portBusyParts,
  pullRequestCareText,
  signInParts,
  setAsideParts,
  sessionParts,
  startFailedParts,
  textArg,
  withTexts,
  type NoticeCatalog,
  scriptBlock,
  scriptResultParts,
  sessionRequestParts,
  countArg
} from "./notice-catalog-types.js";

const START_FAILED: { readonly [S in StartFailedSource]: (detail: string) => string } = {
  stream: (detail) => `[Error starting stream: ${detail}]`,
  queued_message: (detail) => `[Error starting queued message: ${detail}]`,
  session_message: (detail) => `[Error starting a message from another session: ${detail}]`,
  side_task: (detail) => `[Error starting the suggested task: ${detail}]`,
  pull_request: (detail) => `[Error starting work on the pull request: ${detail}]`,
  brief: (detail) => `The design brief could not be sent yet: ${detail}`,
  brief_files: (detail) => `Not attached to the design brief: ${detail}`
};

export const NOTICES_EN: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(
      a,
      ["hooks"],
      ({ hooks }) => `A hook could not run, so its check did not happen\n${hooks}`
    ),
  hook_blocked_prompt: (a) =>
    `Project hook blocked the prompt: ${textArg(a, "reason") ?? "blocked"}`,
  hook_blocked_steer: (a) =>
    `Project hook blocked the queued message: ${textArg(a, "reason") ?? "blocked"}`,
  hook_message: (a) => withTexts(a, ["message"], ({ message }) => `Project hook: ${message}`),
  hooks_off: (a) => {
    const n = countArg(a, "count");
    if (n === undefined) return undefined;
    return n === 1
      ? "1 hook of this project does not run until you allow it: project settings, Hooks."
      : `${n} hooks of this project do not run until you allow them: project settings, Hooks.`;
  },
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "the package changed after the question showed it"
        : p.reason === "unpinnable"
          ? `Mokun could not pin the package (${p.detail})`
          : `Mokun could not copy the package (${p.detail})`;
    return `Skill "${displayInline(p.skill, 120)}": its hooks stay off — ${displayInline(why, 400)}. Nothing was approved; Mokun asks again the next time the skill is activated.`;
  },
  start_failed: (a) => {
    const p = startFailedParts(a);
    return p && START_FAILED[p.source](p.detail);
  },
  run_failed: (a) => withTexts(a, ["detail"], ({ detail }) => `Error: ${detail}`),
  turn_discarded: (a) => {
    const p = discardParts(a);
    if (!p) return undefined;
    if (p.variant === "reason") return p.reason;
    if (p.variant === "provider_retry") {
      const lead = {
        stream_dropped: "Provider stream dropped",
        rate_limited: "Provider rate limit reached",
        not_serving: "Provider is not answering"
      }[p.failure];
      return `${lead}. Mokun is retrying in ${p.seconds}s (attempt ${p.attempt}/${p.limit}).`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `The provider asked to wait ${p.seconds}s before the next request, longer than the ${p.maxSeconds}s Mokun waits.`;
    }
    if (p.variant === "retrying") return `Mokun is retrying this turn — ${p.code}.`;
    return p.code === undefined
      ? "Mokun withdrew the completed answer and is retrying this turn."
      : `Mokun withdrew the completed answer — ${p.code} — and is retrying this turn.`;
  },
  resuming: () => "↻ Resuming task…",
  run_interrupted: () =>
    "⚠ Mokun was closed before this answer was finished. Part of it may be missing.",
  run_stopped: () => "Stopped by you. What was done so far stays.",
  compaction_no_history: () =>
    "No live session history to compact yet. Continue the conversation, then run /compact again.",
  compaction_busy: () =>
    "Cannot compact while a turn is running. Stop or wait for the turn to finish, then run /compact.",
  compaction_done: (a) =>
    a.compacted === true
      ? "Context compacted. Older turns were bridged into a context summary. Recent turns were kept; re-read files if you need exact earlier contents."
      : "Nothing to compact — there is not enough older context beyond the recent keep window.",
  compaction_failed: (a) => withTexts(a, ["error"], ({ error }) => `Compaction failed: ${error}`),
  context_compacted: (a) => {
    if (a.status === "running") return "Compacting context…";
    if (a.status === "failed") return "Context compaction failed";
    const n = compactedCount(a);
    return n === undefined
      ? "Context compacted"
      : `Context compacted · ${n} ${n === 1 ? "message" : "messages"}`;
  },
  agent_started: (a) =>
    withTexts(a, ["title"], ({ title }) => `Started automation “${displayInline(title, 120)}”`),
  session_request_unanswered: (a) => {
    const p = sessionRequestParts(a);
    const how =
      p &&
      (
        {
          completed: "its run finished",
          blocked: "its run was blocked",
          failed: "its run failed",
          cancelled: "its run was stopped",
          ended: "its run ended"
        } as Record<string, string | undefined>
      )[p.reason];
    if (!p || how === undefined) return undefined;
    const chat = `“${displayInline(p.chat, 120)}”`;
    return `${chat} sent no reply to your request: ${how}.`;
  },
  session_request_waiting: (a) => {
    const p = sessionRequestParts(a);
    const what =
      p &&
      (
        { permission: "a permission ask", answer: "a question" } as Record<
          string,
          string | undefined
        >
      )[p.reason];
    if (!p || what === undefined) return undefined;
    const chat = `“${displayInline(p.chat, 120)}”`;
    return `${chat} is stuck on your request: it waits for you to answer ${what}.`;
  },
  agent_script_result: (a) => {
    const p = scriptResultParts(a);
    return p && `Script finished (exit code ${p.exitCode})\n\n${scriptBlock(p.command, p.output)}`;
  },
  session_restored: (a) => {
    const p = sessionParts(a);
    return p && `Session ${p.session} restored (${p.messages} messages).`;
  },
  pull_request_care: (a) =>
    pullRequestCareText(a, {
      ready: (n) => `#${n} can be merged.`,
      conflict: (n) => `#${n} conflicts with its base branch. Write here how to resolve it.`,
      merged: (n) => `#${n} was merged. Mokun no longer looks after it.`,
      closed: (n) => `#${n} was closed. Mokun no longer looks after it.`,
      stopped: (n) => `Mokun no longer looks after #${n}.`,
      stuck: (n, c) => `Failed again in #${n} after a fix: ${c}. Write here how to go on.`
    }),
  chat_forked: (a) =>
    a.fromWorktree === true
      ? "Forked from a chat in its own worktree. This one works in the project folder."
      : "Forked from another chat. Both work on the same files.",
  worktree_merged: (a) =>
    `Merged ${textArg(a, "branch")} into ${textArg(a, "base")}. This chat now works in the project folder.`,
  worktree_discarded: (a) =>
    "Worktree discarded. This chat now works in the project folder." +
    (a.branchKept === true ? ` The branch ${textArg(a, "branch")} is still there.` : ""),
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      (p.filesChanged === 0
        ? "⏪ Checkpoint restored — no file changes to undo"
        : `⏪ Checkpoint restored — ${p.filesChanged} ${p.filesChanged === 1 ? "file change" : "file changes"} undone in ${p.runs} ${p.runs === 1 ? "run" : "runs"}`) +
      (p.rewound ? ", conversation rewound" : "") +
      (p.files !== undefined ? `. ⚠️ Not restored: ${p.files}` : ".") +
      (p.shellRan
        ? " ⚠️ Shell commands also ran in the undone runs — file changes they made were NOT undone."
        : "")
    );
  },
  checkpoint_commits_stay: (a) =>
    withTexts(a, ["commits"], ({ commits }) => `Commits made since then stay: ${commits}.`),
  checkpoint_still_running: (a) =>
    withTexts(
      a,
      ["commands"],
      ({ commands }) =>
        `Still running since then: ${commands}. It may not work with the restored files until it is started again.`
    ),
  checkpoint_kept: (a) =>
    withTexts(a, ["keptFiles"], ({ keptFiles }) => `Your newer changes were kept in: ${keptFiles}`),
  command_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `Command /${command} is no longer available.`),
  mcp_prompt_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `MCP prompt /${command} is not available here.`),
  mcp_prompt_failed: (a) =>
    withTexts(
      a,
      ["command"],
      ({ command }) =>
        withTexts(a, ["error"], ({ error }) => `MCP prompt /${command} failed: ${error}`) ?? ""
    ) || undefined,
  mcp_callback_port_busy: (a) => {
    const p = portBusyParts(a);
    return (
      p &&
      `MCP server ${p.server}: port ${p.port} is busy, so sign-in uses another port. If the server accepts only one redirect URI, close the app using port ${p.port} or change callbackPort.`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `Connector ${p.server} could not use its saved sign-in because the system's secure storage was not available. The saved sign-in is kept; sign in again from the Connectors page if this stays so.`
        : `Connector ${p.server} needs you to sign in again. Mokun did not open a browser; sign in from the Connectors page.`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} was damaged and has been set aside at ${p.movedTo} (kept untouched). ${p.recovered ? "Mokun recovered what was readable into a new file." : "Mokun started a new, empty file."}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} comes from a newer Mokun (schema ${p.found}; this version understands up to ${p.supported}). It is opened read-only and not changed. Update Mokun to use it fully.`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `Updating ${p.database} failed: ${p.error}. ${p.backup ? `A copy from before the update is at ${p.backup}.` : "No copy could be made."} The data was not changed; Mokun tries again at the next start.`
    );
  }
};
