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
import { ControllerToolSurface } from "./agent-controller-tool-surface.js";
import { ControllerSessionState } from "./agent-controller-session-state.js";

/**
 * The composer queue of one conversation: follow-ups, steering, and the notes
 * an idle chat takes without a run. Submitting is the subclass's.
 */
export abstract class AgentControllerQueue {
  protected readonly session = new ControllerSessionState();
  public readonly flushItems = new ComposerItemTracker(() => this.store.getState().composerQueue);
  /** Bumped by every Stop — a flushed run the user stopped ends the chain. */
  protected stopCount = 0;
  protected abstract readonly toolSurface: ControllerToolSurface;

  constructor(
    public store: AgentStore,
    protected deps: AgentControllerDeps
  ) {}

  public abstract sendComposer(input: string, options?: SendComposerOptions): Promise<void>;

  /** Enqueue a follow-up while a turn is generating (FIFO; never replaces). */
  public enqueueComposerFollowUp(item: ComposerQueueItem): void {
    const stamped = withComposerSteerability(item, this.composerSteerContext());
    this.store.setState((prev) => ({
      ...prev,
      composerQueue: appendComposerQueue(prev.composerQueue, stamped)
    }));
  }

  /** Remove one queued item, or all of them when `id` is omitted. */
  public clearComposerQueue(id?: string): void {
    this.store.setState((prev) => ({
      ...prev,
      composerQueue: removeComposerQueueItem(prev.composerQueue, id)
    }));
  }

  /** Edit one queued item in place (same id and position). */
  public replaceComposerQueueItem(item: ComposerQueueItem): void {
    const stamped = withComposerSteerability(item, this.composerSteerContext());
    this.store.setState((prev) => ({
      ...prev,
      composerQueue: replaceComposerQueueItem(prev.composerQueue, stamped)
    }));
  }

  /**
   * Steer: the running agent reads this item at its next turn boundary (plain
   * text only — see `composerSteerBlocker`). When nothing is generating, THIS
   * item is sent right away through the full submit pipeline instead.
   */
  public steerComposerQueue(id: string): SteerComposerQueueResult {
    const queue = this.store.getState().composerQueue;
    if (!this.store.getState().generating) {
      if (!queue?.some((item) => item.id === id)) return { ok: false, reason: "not_found" };
      void this.flushComposerQueue(id);
      return { ok: true, queue: [...queue] };
    }
    const result = steerComposerQueueItem(queue, id, this.composerSteerContext());
    if (!result.ok) return result;
    this.store.setState((prev) => ({ ...prev, composerQueue: result.queue }));
    return result;
  }

  /**
   * Hand steered items to the running orchestrator (turn-boundary injection):
   * each passes the user's UserPromptSubmit hook, leaves the queue and appears
   * in the transcript as a user message now; a blocked one returns to the queue.
   */
  public takeSteeredComposerInputs(): Promise<SteeredUserInput[]> {
    return takeSteeredComposerInputs({
      store: this.store,
      hookRunner: this.deps.hookRunner ?? undefined,
      workspaceRoot: this.deps.workspaceRoot,
      getEpoch: () => this.session.epoch,
      splitLiveTurn: () => this.session.eventBridge?.splitLiveTurnBeforeSteer()
    });
  }

  /** MCP servers the running submit offers — a steer may not need more. */
  private composerSteerContext(): ComposerSteerContext {
    return {
      activeMcpServers: new Set([
        ...this.toolSurface.taskEnabledMcpServers,
        ...this.toolSurface.sessionComposerMcpPins
      ])
    };
  }

  /** Send the next queued follow-up once generation settles (`id`: the item the user steered while idle). */
  public async flushComposerQueue(id?: string): Promise<void> {
    return flushComposerQueue(
      {
        store: this.store,
        attachments: this.deps.attachments,
        flushItems: this.flushItems,
        epoch: () => this.session.epoch,
        stopCount: () => this.stopCount,
        send: (input, options) => this.sendComposer(input, options),
        note: (item) => this.noteQueuedItem(item)
      },
      id
    );
  }

  /** An FYI from another session, kept in this idle chat without a run (`session-message-note.ts`). */
  public noteSessionMessage(text: string, origin: SessionMessageOrigin): void {
    recordSessionNote(this.store, this.session, text, origin);
  }

  /** Puts FYIs from other sessions that no run took into the transcript (a chat about to be released keeps nothing in its queue). */
  public settlePassiveQueue(): void {
    settlePassiveQueueItems(this.store, (item) => this.noteQueuedItem(item));
  }

  protected noteQueuedItem(item: ComposerQueueItem): void {
    if (item.notice) this.noteHarnessNotice(item.notice, item.text);
    else if (item.fromSession) this.noteSessionMessage(item.text, item.fromSession);
  }

  /** A note from the harness to an idle chat: the user reads it in their language, the model reads `text` (`session-message-note.ts`). */
  public noteHarnessNotice(notice: NonNullable<ComposerQueueItem["notice"]>, text: string): void {
    recordHarnessNote(this.store, this.session, notice, text);
  }
}
