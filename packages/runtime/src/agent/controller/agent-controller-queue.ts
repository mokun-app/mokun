import type { AgentStore } from "../store/agent-store.js";
import type { AgentControllerDeps } from "./agent-controller-deps.js";
import type { SessionMessageOrigin } from "../../contracts/store-message.js";
import { flushComposerQueue, settlePassiveQueueItems } from "./agent-controller-composer-flush.js";
import { recordHarnessNote, recordSessionNote } from "./session-message-note.js";
import {
  appendComposerQueue,
  removeComposerQueueItem,
  replaceComposerQueueItem,
  steerComposerQueueItem,
  withComposerSteerability,
  type ComposerQueueItem,
  type ComposerSteerContext,
  type SteerComposerQueueResult
} from "../composer-queue.js";
import { ComposerItemTracker } from "../composer/composer-item-tracker.js";
import { takeSteeredComposerInputs } from "../composer/composer-queue-steer.js";
import type { SteeredUserInput } from "../orchestrator/types.js";
import type { SendComposerOptions } from "../composer/send-composer.js";
import type { ControllerToolSurface } from "./agent-controller-tool-surface.js";
import type { ControllerSessionState } from "./agent-controller-session-state.js";

/** What the composer queue reads and drives on its controller. */
export interface ComposerQueueHost {
  store: AgentStore;
  deps: Pick<AgentControllerDeps, "attachments" | "hookRunner" | "workspaceRoot">;
  session: ControllerSessionState;
  /** MCP servers the running submit offers. */
  toolSurface: Pick<ControllerToolSurface, "taskEnabledMcpServers" | "sessionComposerMcpPins">;
  /** How many times the user pressed Stop. */
  stopCount: () => number;
  /** The full submit pipeline, for a queued item that starts its own run. */
  send: (input: string, options: SendComposerOptions) => Promise<void>;
}

/**
 * The composer queue of one conversation: follow-ups, steering, and the notes
 * an idle chat takes without a run.
 */
export class ControllerComposerQueue {
  readonly flushItems = new ComposerItemTracker(() => this.host.store.getState().composerQueue);

  constructor(private readonly host: ComposerQueueHost) {}

  /** A settled run left the next message unsent because the user is changing it: the Stop count then. */
  private waitsForEdit: number | undefined;

  /** Enqueue a follow-up while a turn is generating (FIFO; never replaces). */
  public enqueueComposerFollowUp(item: ComposerQueueItem): void {
    const stamped = withComposerSteerability(item, this.composerSteerContext());
    this.host.store.setState((prev) => ({
      ...prev,
      composerQueue: appendComposerQueue(prev.composerQueue, stamped)
    }));
  }

  /** Remove one queued item, or all of them when `id` is omitted. */
  public clearComposerQueue(id?: string): void {
    this.host.store.setState((prev) => ({
      ...prev,
      composerQueue: removeComposerQueueItem(prev.composerQueue, id)
    }));
    this.sendAfterEdit();
  }

  /** Edit one queued item in place (same id and position). */
  public replaceComposerQueueItem(item: ComposerQueueItem): void {
    const stamped = withComposerSteerability(item, this.composerSteerContext());
    this.host.store.setState((prev) => ({
      ...prev,
      composerQueue: replaceComposerQueueItem(prev.composerQueue, stamped)
    }));
    this.sendAfterEdit();
  }

  /** What an edit held back goes out once no edit holds it any more. */
  private sendAfterEdit(): void {
    const owedAt = this.waitsForEdit;
    this.waitsForEdit = undefined;
    // A Stop since then leaves the queue to the user.
    if (owedAt === this.host.stopCount()) void this.flushComposerQueue();
  }

  /**
   * Steer: the running agent reads this item at its next turn boundary (plain
   * text only — see `composerSteerBlocker`). When nothing is generating, THIS
   * item is sent right away through the full submit pipeline instead.
   */
  public steerComposerQueue(id: string): SteerComposerQueueResult {
    const queue = this.host.store.getState().composerQueue;
    if (!this.host.store.getState().generating) {
      if (!queue?.some((item) => item.id === id)) return { ok: false, reason: "not_found" };
      void this.flushComposerQueue(id);
      return { ok: true, queue: [...queue] };
    }
    const result = steerComposerQueueItem(queue, id, this.composerSteerContext());
    if (!result.ok) return result;
    this.host.store.setState((prev) => ({ ...prev, composerQueue: result.queue }));
    return result;
  }

  /**
   * Hand steered items to the running orchestrator (turn-boundary injection):
   * each passes the user's UserPromptSubmit hook, leaves the queue and appears
   * in the transcript as a user message now; a blocked one returns to the queue.
   */
  public takeSteeredComposerInputs(): Promise<SteeredUserInput[]> {
    return takeSteeredComposerInputs({
      store: this.host.store,
      hookRunner: this.host.deps.hookRunner ?? undefined,
      workspaceRoot: this.host.deps.workspaceRoot,
      getEpoch: () => this.host.session.epoch,
      splitLiveTurn: () => this.host.session.eventBridge?.splitLiveTurnBeforeSteer()
    });
  }

  /** MCP servers the running submit offers — a steer may not need more. */
  private composerSteerContext(): ComposerSteerContext {
    return {
      activeMcpServers: new Set([
        ...this.host.toolSurface.taskEnabledMcpServers,
        ...this.host.toolSurface.sessionComposerMcpPins
      ])
    };
  }

  /** Send the next queued follow-up once generation settles (`id`: the item the user steered while idle). */
  public async flushComposerQueue(id?: string): Promise<void> {
    return flushComposerQueue(
      {
        store: this.host.store,
        attachments: this.host.deps.attachments,
        flushItems: this.flushItems,
        epoch: () => this.host.session.epoch,
        stopCount: this.host.stopCount,
        send: this.host.send,
        note: (item) => this.noteQueuedItem(item),
        waitForEdit: () => {
          this.waitsForEdit = this.host.stopCount();
        }
      },
      id
    );
  }

  /** An FYI from another session, kept in this idle chat without a run (`session-message-note.ts`). */
  public noteSessionMessage(text: string, origin: SessionMessageOrigin): void {
    recordSessionNote(this.host.store, this.host.session, text, origin);
  }

  /** Puts FYIs from other sessions that no run took into the transcript (a chat about to be released keeps nothing in its queue). */
  public settlePassiveQueue(): void {
    settlePassiveQueueItems(this.host.store, (item) => this.noteQueuedItem(item));
  }

  private noteQueuedItem(item: ComposerQueueItem): void {
    if (item.notice) this.noteHarnessNotice(item.notice, item.text);
    else if (item.fromSession) this.noteSessionMessage(item.text, item.fromSession);
  }

  /** A note from the harness to an idle chat: the user reads it in their language, the model reads `text` (`session-message-note.ts`). */
  public noteHarnessNotice(notice: NonNullable<ComposerQueueItem["notice"]>, text: string): void {
    recordHarnessNote(this.host.store, this.host.session, notice, text);
  }
}
