/** One sub-agent opened: its own chat, drawn like the main one and followed while the agent works. */

import {
  INITIAL_CHAT_STORE_VIEW,
  type ChatStoreView
} from "../../../tauri-gui/src/application/chat-store-view.js";
import type { SubAgentRun } from "../../../tauri-gui/src/domain/sub-agent-runs.js";

import type { App } from "../app.js";
import { Folds } from "../ui/folds.js";
import { Prose } from "../ui/prose.js";
import { waitsForPerson } from "../ui/status.js";
import { agentFacts, agentReport } from "../ui/sub-agent.js";
import { paint } from "../ui/theme.js";
import { Transcript } from "../ui/transcript.js";
import { isRecord, records } from "./values.js";

/** Time between two looks at a working agent's chat. @provenance design */
const LOOK_MS = 1_000;

type Row = Record<string, unknown>;

/** The agent's chat as last read, in the shape the transcript draws. */
export class AgentChat {
  /** Null until the first answer. */
  view: ChatStoreView | null = null;
  /** The first answer is in, or will not come. */
  answered = false;
  private readonly clock: ReturnType<typeof setInterval>;
  private reading = false;
  private live = true;
  /** Rows by id: an unchanged one stays the same object, which what is drawn and loaded hangs on. */
  private kept = new Map<unknown, { wire: string; row: Row }>();
  private readonly chat: { id: string; agentId: string };

  constructor(
    private readonly app: App,
    agentId: string,
    private readonly running: () => boolean
  ) {
    this.chat = { id: app.view().focusedSessionId ?? "", agentId };
    this.clock = setInterval(() => void this.look(), LOOK_MS);
    void this.look();
  }

  close(): void {
    clearInterval(this.clock);
  }

  /** Reads the chat while there may be something new in it. */
  async look(): Promise<void> {
    if (this.reading || !(this.live || this.running())) return;
    this.reading = true;
    try {
      const answer = await this.app.call("fetchSubAgentChat", this.chat);
      if (isRecord(answer)) this.take(answer);
    } catch {
      // What is on screen stays; an agent at work is asked again.
      this.live = false;
    }
    this.reading = false;
    this.answered = true;
    this.app.refresh();
  }

  private take(answer: Row): void {
    this.live = answer.generating === true;
    const messages = this.keep(records(answer, "messages"));
    const stream = {
      ...INITIAL_CHAT_STORE_VIEW.stream,
      messages,
      liveTurn: answer.liveTurnPresentation ?? null,
      streamingText: answer.streamingText ?? null,
      streamingReasoning: answer.streamingReasoning ?? null,
      scalars: { generating: this.live },
      transcriptOlderAvailable: answer.olderAvailable === true
    } as ChatStoreView["stream"];
    this.view = messages.length ? { ...INITIAL_CHAT_STORE_VIEW, stream } : null;
  }

  private keep(rows: Row[]): Row[] {
    const next = rows.map((row) => {
      const wire = JSON.stringify(row);
      const before = this.kept.get(row.id);
      return before?.wire === wire ? before : { wire, row };
    });
    this.kept = new Map(next.map((entry) => [entry.row.id, entry]));
    return next.map(({ row }) => row);
  }

  details(messageId: string): Promise<unknown> {
    return this.app.call("fetchMessageDetails", { ...this.chat, messageId });
  }

  turn(turnId: string): Promise<unknown> {
    return this.app.call("fetchTurnDetails", { ...this.chat, turnId });
  }
}

/** Opens the agent `find` returns; a run stored without its chat shows its task, steps and report. */
export function openAgentChat(
  app: App,
  agentId: string,
  find: () => SubAgentRun | undefined,
  stop: (run: SubAgentRun) => void
): void {
  const chat = new AgentChat(app, agentId, () => find()?.model.status === "running");
  const prose = new Prose();
  const folds = new Folds();
  const transcript = new Transcript({
    view: () => chat.view ?? INITIAL_CHAT_STORE_VIEW,
    folds,
    waiting: () => waitsForPerson(app.view()),
    details: (id) => chat.details(id),
    turn: (id) => chat.turn(id),
    openAgent: () => {},
    redraw: () => app.refresh(),
    hold: () => panel.hold()
  });
  const lines = (width: number): string[] => {
    if (chat.view) return transcript.render(width);
    const run = find();
    if (!run) return ["This sub-agent is gone"];
    return chat.answered ? agentReport(run, width, prose) : [];
  };
  const { panel } = app.reader(
    {
      title: find()?.name ?? "Sub-agent",
      lines,
      head: () => {
        const run = find();
        return run ? [paint.muted(agentFacts(run, Date.now())), ""] : [];
      },
      keys: [
        { key: "ctrl+o", label: "open all steps", run: () => folds.toggleAll() },
        {
          key: "ctrl+d",
          label: "stop",
          run: () => {
            const run = find();
            if (run) stop(run);
          }
        }
      ],
      end: true,
      steady: true,
      pointer: (event) => (event ? transcript.handleMouse(event) : void transcript.leave())
    },
    () => chat.close()
  );
}
