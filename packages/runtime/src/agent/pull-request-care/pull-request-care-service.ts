/**
 * Looks after the pull requests the chats of this runtime were asked to: one
 * timer per chat, each look read → news → request into that chat. A chat that
 * is working or waits for the user is not looked for: its news stay on GitHub
 * until it is idle, so nothing is queued, lost at a restart or worked on twice.
 */

import { nextPullRequestPollMs, PULL_REQUEST_POLL_IDLE_MS } from "../../tools/git/git-pr-poll.js";
import type { PullRequestStatus } from "../../tools/git/git-pr-tools.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { SendComposerOptions } from "../send-composer-options.js";
import type { AgentStore } from "../store/agent-store.js";
import { listSessionPullRequestCare } from "../../sessions/session-pull-request-care.js";
import { chatWrote } from "./own-comments.js";
import {
  loadPullRequestCare,
  savePullRequestCare,
  type PullRequestCare,
  type PullRequestCareOptions
} from "./pull-request-care.js";
import { pullRequestNews, type PullRequestEvent } from "./pull-request-events.js";
import { lookAtPullRequest } from "./pull-request-look.js";
import { tellPullRequestNews } from "./pull-request-notice.js";
import { pullRequestRequest } from "./pull-request-request.js";

/** A chat opened to be told something; `release` lets it go. */
export interface CareChat {
  store: Pick<AgentStore, "applyNotice" | "setState">;
  send(text: string, options: SendComposerOptions): Promise<unknown>;
  release(): void;
}

export interface PullRequestCareHost {
  /** Whether this runtime serves the stored chat. */
  serves(sessionId: string): boolean;
  /** The folder the chat works in (its worktree, if it has one). */
  folderOf(sessionId: string): string;
  /** The chat works or waits for the user. */
  isBusy(sessionId: string): boolean;
  openChat(sessionId: string): CareChat | null;
  /** What clients show of the care changed. */
  onChange(): void;
  onActivityChange(listener: () => void): () => void;
  look?: typeof lookAtPullRequest;
}

/** What clients show of a chat's care. */
export interface PullRequestCareView extends PullRequestCareOptions {
  number: number;
  /** Checks that failed again after a fix and wait for the user. */
  stuckChecks: string[];
  /** The last look failed: offline, or `gh` is signed out. */
  unreachable?: true;
}

export class PullRequestCareService {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly unreachable = new Set<string>();
  /** Chats whose look came due while they were busy. */
  private readonly waiting = new Set<string>();
  private readonly looking = new Set<string>();
  /** The care of chats without a message yet: they are not stored, and neither is this. */
  private readonly unsaved = new Map<string, PullRequestCare>();
  private readonly offActivity: () => void;
  private stopped = false;

  constructor(private readonly host: PullRequestCareHost) {
    this.offActivity = host.onActivityChange(() => this.serveWaiting());
    for (const sessionId of listSessionPullRequestCare()) {
      if (host.serves(sessionId)) this.schedule(sessionId, 0);
    }
  }

  stop(): void {
    this.stopped = true;
    this.offActivity();
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  view(sessionId: string): PullRequestCareView | null {
    const care = this.load(sessionId);
    if (!care) return null;
    return {
      number: care.number,
      ...care.options,
      stuckChecks: care.memory.stuckChecks,
      ...(this.unreachable.has(sessionId) ? { unreachable: true as const } : {})
    };
  }

  /** Whether another chat of the project looks after the pull request at `url`. */
  lookedAfterElsewhere(sessionId: string, url: string): boolean {
    const chats = new Set([...listSessionPullRequestCare(), ...this.unsaved.keys()]);
    chats.delete(sessionId);
    return [...chats].some((id) => this.host.serves(id) && this.load(id)?.url === url);
  }

  /** Whether a push of `branch` from this chat needs no question; undefined when it looks after none. */
  pushConsent(sessionId: string): { number: number; branch: string; granted: boolean } | undefined {
    const care = this.load(sessionId);
    return care
      ? { number: care.number, branch: care.branch, granted: care.options.pushWithoutAsking }
      : undefined;
  }

  allowPush(sessionId: string): void {
    const care = this.load(sessionId);
    if (!care) return;
    this.save(sessionId, { ...care, options: { ...care.options, pushWithoutAsking: true } });
  }

  /** Starts or changes the care of a chat; throws when the pull request cannot be read. */
  async set(
    sessionId: string,
    pullRequest: PullRequestStatus,
    options: PullRequestCareOptions
  ): Promise<void> {
    const { number, url, branch } = pullRequest;
    const known = this.load(sessionId);
    const memory =
      known?.number === number
        ? known.memory
        : (await this.look(sessionId, number, undefined)).memory;
    const care = { number, url, branch, options, memory };
    this.unsaved.set(sessionId, care);
    this.save(sessionId, care);
    this.schedule(sessionId, 0);
  }

  /** The user ends the care: a line in the chat says so, as it does when the pull request ends. */
  end(sessionId: string): void {
    const care = this.load(sessionId);
    this.drop(sessionId);
    const chat = care && this.host.openChat(sessionId);
    if (!chat) return;
    try {
      chat.store.applyNotice("pull_request_care", { number: care.number, news: "stopped" });
    } finally {
      chat.release();
    }
  }

  private drop(sessionId: string): void {
    this.save(sessionId, null);
    this.forget(sessionId);
  }

  private look(sessionId: string, number: number, memory: PullRequestCare["memory"] | undefined) {
    return (this.host.look ?? lookAtPullRequest)(
      this.host.folderOf(sessionId),
      number,
      memory,
      (body) => chatWrote(sessionId, body)
    );
  }

  private load(sessionId: string): PullRequestCare | undefined {
    return loadPullRequestCare(sessionId) ?? this.unsaved.get(sessionId);
  }

  private save(sessionId: string, care: PullRequestCare | null): void {
    const stored = savePullRequestCare(sessionId, care);
    if (stored || !care) this.unsaved.delete(sessionId);
    else if (this.unsaved.has(sessionId)) this.unsaved.set(sessionId, care);
    this.host.onChange();
  }

  private forget(sessionId: string): void {
    const timer = this.timers.get(sessionId);
    if (timer) clearTimeout(timer);
    this.timers.delete(sessionId);
    this.waiting.delete(sessionId);
    this.unreachable.delete(sessionId);
    this.unsaved.delete(sessionId);
  }

  private schedule(sessionId: string, delayMs: number): void {
    if (this.stopped) return;
    const timer = this.timers.get(sessionId);
    if (timer) clearTimeout(timer);
    const next = setTimeout(() => void this.visit(sessionId), delayMs);
    next.unref?.();
    this.timers.set(sessionId, next);
  }

  private serveWaiting(): void {
    for (const sessionId of [...this.waiting]) {
      if (this.host.isBusy(sessionId)) continue;
      this.waiting.delete(sessionId);
      this.schedule(sessionId, 0);
    }
  }

  private noteReach(sessionId: string, reached: boolean): void {
    if (reached !== this.unreachable.has(sessionId)) return;
    if (reached) this.unreachable.delete(sessionId);
    else this.unreachable.add(sessionId);
    this.host.onChange();
  }

  private async visit(sessionId: string): Promise<void> {
    if (this.stopped || this.looking.has(sessionId)) return;
    const care = this.load(sessionId);
    if (!care) return this.forget(sessionId);
    if (this.host.isBusy(sessionId)) {
      this.waiting.add(sessionId);
      return;
    }
    this.looking.add(sessionId);
    let delay = PULL_REQUEST_POLL_IDLE_MS;
    try {
      const { look } = await this.look(sessionId, care.number, care.memory);
      this.noteReach(sessionId, true);
      delay = nextPullRequestPollMs(look.status);
      if (!this.tell(sessionId, care, look)) return;
    } catch (error) {
      console.warn(`[pull-request-care] look failed: ${unknownErrorMessage(error)}`);
      this.noteReach(sessionId, false);
    } finally {
      this.looking.delete(sessionId);
    }
    this.schedule(sessionId, delay);
  }

  /** Puts the news of one look into the chat. False once nothing is left to look after. */
  private tell(
    sessionId: string,
    before: PullRequestCare,
    look: Parameters<typeof pullRequestNews>[1]
  ): boolean {
    // The user may have switched something, or started a run, while GitHub answered.
    const care = this.load(sessionId);
    if (!care || care.number !== before.number) {
      if (!care) this.forget(sessionId);
      return care !== undefined;
    }
    if (this.host.isBusy(sessionId)) {
      this.waiting.add(sessionId);
      return false;
    }
    const { events, memory } = pullRequestNews(care.memory, look, {
      checks: care.options.fixChecks,
      comments: care.options.answerComments
    });
    const ended = events.some((event) => event.kind === "ended");
    if (events.length > 0) {
      const chat = this.host.openChat(sessionId);
      if (!chat) {
        this.forget(sessionId);
        return false;
      }
      try {
        this.deliver(chat, care, events);
      } finally {
        chat.release();
      }
    }
    if (ended) {
      this.drop(sessionId);
      return false;
    }
    if (JSON.stringify(memory) !== JSON.stringify(care.memory)) {
      this.save(sessionId, { ...care, memory });
    }
    return true;
  }

  private deliver(
    chat: CareChat,
    care: PullRequestCare,
    events: readonly PullRequestEvent[]
  ): void {
    for (const event of events) tellPullRequestNews(chat.store, care.number, event);
    const request = pullRequestRequest(care, events);
    if (!request) return;
    void chat
      .send(request.text, {
        pullRequestNews: request.news,
        untrustedInput: { text: request.outside }
      })
      .catch((error: unknown) => {
        chat.store.setState((prev) => ({ ...prev, generating: false, isLoading: false }));
        chat.store.applyNotice("start_failed", {
          source: "pull_request",
          detail: unknownErrorMessage(error)
        });
      });
  }
}
