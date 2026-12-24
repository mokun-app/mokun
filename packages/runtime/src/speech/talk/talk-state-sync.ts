/** How a talk session follows its conversation's state: the run's start and end, the answer text, the running step. */

import type { AgentState } from "../../agent/store/agent-store-types.js";
import type { PresentationIcon } from "../../contracts/presentation-types.js";
import { runningToolStep, type TurnCues } from "./talk-cues.js";
import type { PendingTurn, TalkRun } from "./talk-run.js";
import type { FedChunk, SegmentFeed } from "./talk-segment-feed.js";
import { stampTalkMessages } from "./talk-stamp.js";
import type { TalkStateWriter } from "./talk-state-writer.js";
import type { TalkSessionPorts } from "./talk-types.js";

/** What a tool step shows while the answer is silent: the running step's own title. */
export function talkStatusOf(state: AgentState): string | undefined {
  return runningToolStep(state)?.title || undefined;
}

/** Stamps the session's new messages; true when it wrote (the next state frame carries on). */
function restampMessages(
  store: TalkSessionPorts["store"],
  state: AgentState,
  startedAt: number
): boolean {
  if (stampTalkMessages(state.messages, startedAt) === state.messages) return false;
  store.setState((prev) => ({ ...prev, messages: stampTalkMessages(prev.messages, startedAt) }));
  return true;
}

/** The running tool step into the state's `status` / `statusIcon`; the step's icon when one started. */
function patchStatus(
  patch: TalkStateWriter["patch"],
  state: AgentState,
  status: string
): PresentationIcon | undefined {
  const step = runningToolStep(state);
  patch({ status: status || undefined, statusIcon: status ? step?.icon : undefined });
  return status ? step?.icon : undefined;
}

export interface StateSyncEnv {
  run: TalkRun;
  ports: TalkSessionPorts;
  startedAt: number;
  feed: SegmentFeed;
  cues: TurnCues;
  writer: TalkStateWriter;
  speak(fed: readonly FedChunk[]): void;
  beginTurn(next: PendingTurn): void;
  settleIfDone(): void;
}

/** One state of the conversation: a run starting begins the pending turn, text goes to the voice, a run ending closes the turn. */
export function followState(env: StateSyncEnv, state: AgentState): void {
  const { run, feed, cues, writer } = env;
  if (run.stopped) return;
  if (restampMessages(env.ports.store, state, env.startedAt)) return;
  const status = talkStatusOf(state) ?? "";
  const before = run.seen;
  run.seen = { text: state.streamingText, generating: state.generating, status };
  let previousText = before.text;
  if (state.generating && !before.generating) {
    run.turnDone = false;
    if (run.pending) {
      env.beginTurn(run.pending);
      previousText = null;
    } else if (writer.current().phase === "listening") writer.setPhase("thinking");
  }
  if (state.streamingText !== previousText) env.speak(feed.update(state.streamingText));
  if (!state.generating && before.generating) {
    env.speak(feed.finish());
    run.turnDone = true;
    cues.clear();
    // A steered or removed follow-up starts no run: nothing is left to begin.
    if (run.pending && (state.composerQueue ?? []).length === 0) run.pending = null;
    env.settleIfDone();
  }
  if (status !== before.status) {
    const icon = patchStatus(writer.patch, state, status);
    if (icon) cues.status(icon);
  }
}
