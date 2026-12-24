/**
 * Turn-boundary hand-off of steered queue items to the running agent.
 *
 * A steered message is a user prompt like any other, so the user's
 * `UserPromptSubmit` hook sees it first: a block sends the item back to the
 * queue (un-steered, with the hook's reason) instead of into the run. An
 * accepted item leaves the queue and joins the transcript as a user bubble
 * without resetting the run — the live rail is split so the steps before the
 * steer stay above the new bubble (`AgentEventBridge.splitLiveTurnBeforeSteer`).
 */
import type { AgentStore } from "../store/agent-store.js";
import type { LiveTurnPresentation } from "../../contracts/presentation-types.js";
import type { SteeredUserInput } from "../orchestrator/types.js";
import {
  formatHookList,
  formatHooksNotRun,
  type HookRunResult
} from "../../hooks/project-hooks.js";
import {
  requeueComposerQueueItem,
  takeSteeredComposerItems,
  type ComposerQueueItem
} from "./composer-queue.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export interface SteerHandOffHost {
  store: AgentStore;
  hookRunner?:
    | { run(event: "UserPromptSubmit", input: Record<string, unknown>): Promise<HookRunResult> }
    | undefined;
  workspaceRoot: string;
  /** Bumped by cancel — an item whose run was stopped meanwhile goes back. */
  getEpoch(): number;
  splitLiveTurn(): { assistantId: string; turnPresentation: LiveTurnPresentation } | undefined;
}

export async function takeSteeredComposerInputs(
  host: SteerHandOffHost
): Promise<SteeredUserInput[]> {
  const { steered } = takeSteeredComposerItems(host.store.getState().composerQueue);
  if (steered.length === 0) return [];
  // Out of the queue before any await: a concurrent flush or second drain
  // must never pick the same item twice.
  const ids = new Set(steered.map((item) => item.id));
  host.store.setState((prev) => ({
    ...prev,
    composerQueue: (prev.composerQueue ?? []).filter((item) => !ids.has(item.id))
  }));
  const epoch = host.getEpoch();
  const joined: SteeredUserInput[] = [];
  for (const item of steered) {
    if (item.notice) {
      // The harness's own note: no prompt hook, no user bubble.
      host.store.applyNotice(item.notice.kind, item.notice.args as never, undefined, item.text);
      joined.push({ text: item.text });
      continue;
    }
    const verdict = await runPromptHook(host, item.text);
    if (host.getEpoch() !== epoch) {
      requeue(host, item);
      continue;
    }
    if (verdict.blocked) {
      const reason = verdict.reason?.trim();
      requeue(host, item, reason || "blocked");
      host.store.applyNotice("hook_blocked_steer", reason ? { reason } : {});
      continue;
    }
    host.store.applySteeredUserMessage(item.text, host.splitLiveTurn(), item.fromSession);
    const hookContext = [verdict.notRunNotice, verdict.additionalContext]
      .filter((part): part is string => Boolean(part?.trim()))
      .join("\n\n");
    joined.push({
      text: item.text,
      ...(hookContext ? { hookContext } : {}),
      ...(item.fromSession ? { fromSession: true } : {})
    });
  }
  return joined;
}

function requeue(host: SteerHandOffHost, item: ComposerQueueItem, reason?: string): void {
  host.store.setState((prev) => ({
    ...prev,
    composerQueue: requeueComposerQueueItem(prev.composerQueue, item, reason)
  }));
}

async function runPromptHook(
  host: SteerHandOffHost,
  prompt: string
): Promise<{
  blocked: boolean;
  reason?: string;
  additionalContext?: string;
  notRunNotice?: string;
}> {
  if (!host.hookRunner) return { blocked: false };
  let result: HookRunResult;
  try {
    result = await host.hookRunner.run("UserPromptSubmit", { cwd: host.workspaceRoot, prompt });
  } catch (error) {
    // Same class as a hook that could not run: never silent, never a block.
    result = {
      blocked: false,
      notRun: [`UserPromptSubmit (${unknownErrorMessage(error)})`]
    };
  }
  const notRunNotice = formatHooksNotRun(result.notRun);
  if (notRunNotice) {
    host.store.applyNotice("hook_not_run", { hooks: formatHookList(result.notRun ?? []) });
  }
  return {
    blocked: result.blocked,
    ...(result.reason ? { reason: result.reason } : {}),
    ...(result.additionalContext ? { additionalContext: result.additionalContext } : {}),
    ...(notRunNotice ? { notRunNotice } : {})
  };
}
