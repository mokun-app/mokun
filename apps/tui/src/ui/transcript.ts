/** The conversation: stored messages, then the live turn and the streaming answer. */

import type { Component, TuiMouseEvent, TuiMouseEventResult } from "@earendil-works/pi-tui";

import type {
  ChatMessage,
  ChatStepView,
  TurnPresentationView
} from "../../../tauri-gui/src/domain/presentation.js";
import {
  buildTimelineRows,
  type TimelineRows
} from "../../../tauri-gui/src/features/chat/timeline-rows.js";
import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import {
  collectSubAgentRuns,
  readRunStarts,
  resolveRailRun
} from "../../../tauri-gui/src/domain/sub-agent-runs.js";
import { readActiveSubAgents } from "../../../tauri-gui/src/domain/sub-agents.js";

import type { Folds } from "./folds.js";
import { band, codeRow, INSET, inset } from "./grid.js";
import { fit, wrap } from "./lines.js";
import { Pointer } from "./pointer.js";
import { flatRows, Prose } from "./prose.js";
import { plainRows, stacked, type Row } from "./rows.js";
import { shimmer, spinner } from "./spinner.js";
import { waitingWords } from "./waiting.js";
import { StepDetails } from "./step-details.js";
import { createHighlighter } from "./syntax.js";
import { agentKey, type OpenAgent } from "./sub-agent.js";
import { paint } from "./theme.js";
import { TurnBodies } from "./turn-bodies.js";
import type { TurnContext } from "./turn-context.js";
import { liveRail, outlineLines, railBlocks, storedRail, toolRows } from "./turn.js";

export interface TranscriptSource {
  view(): ChatStoreView;
  folds: Folds;
  /** The run waits for the person. */
  waiting(): boolean;
  /** The runtime's `fetchMessageDetails` result for one row of the shown chat. */
  details(messageId: string): Promise<unknown>;
  /** The runtime's `fetchTurnDetails` result for one turn of the shown chat. */
  turn(turnId: string): Promise<unknown>;
  openAgent: OpenAgent;
  redraw(): void;
  /** Keeps the rows on screen where they are while something under them opens. */
  hold(): void;
}

/** A stored message drawn with nothing opened in it: only its width and the folds can change it. */
interface Drawn {
  revision: number;
  width: number;
  rows: Row[];
}

const isThinking = (step: ChatStepView): boolean => step.kind === "thinking";

export class Transcript implements Component {
  private readonly prose: Prose;
  private readonly details: StepDetails;
  private readonly bodies: TurnBodies;
  private drawn = new WeakMap<ChatMessage, Drawn>();
  private timeline: { messages: unknown; liveTurn: unknown; rows: TimelineRows } | null = null;
  /** What each thought of the running turn streamed: the wire keeps a preview once it is over. */
  private readonly streamed = new Map<string, string>();
  /** The thought in progress: when it was first seen, and how many steps of the turn came before. */
  private thinking: { since: number; after: number } | null = null;
  private readonly pointer: Pointer;

  constructor(private readonly source: TranscriptSource) {
    const highlight = createHighlighter(() => {
      this.invalidate();
      source.redraw();
    });
    this.prose = new Prose(highlight);
    this.pointer = new Pointer(
      () => source.redraw(),
      () => source.hold()
    );
    this.details = new StepDetails(
      (id) => source.details(id),
      () => source.redraw()
    );
    this.bodies = new TurnBodies(
      (id) => source.turn(id),
      () => source.redraw()
    );
  }

  invalidate(): void {
    this.prose.clear();
    this.drawn = new WeakMap();
  }

  /** The pointer is somewhere else. */
  leave(): void {
    this.pointer.leave();
  }

  showsAgent(agentId: string): boolean {
    return this.pointer.holds(agentKey(agentId));
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    return this.pointer.handle(event);
  }

  private context(width: number, opened: () => void): TurnContext {
    const { messages, scalars } = this.source.view().stream;
    const tools = toolRows(messages);
    const now = Date.now();
    return {
      width,
      now,
      waiting: this.source.waiting(),
      folds: this.source.folds,
      messageFor: (id) => tools.get(id),
      details: this.details,
      prose: (key, markdown) => this.prose.rows(key, markdown, width),
      agent: (calls, agentId) => {
        const id = resolveRailRun(readRunStarts(messages), calls, agentId)?.subAgentRun?.agentId;
        const roster = readActiveSubAgents(scalars.activeSubAgents);
        const runs = collectSubAgentRuns(messages, roster, now);
        return runs.find((run) => run.agentId === (id ?? agentId));
      },
      openAgent: this.source.openAgent,
      thought: (step, room) => {
        const streamed = this.streamed.get(step.id) ?? "";
        const known = step.reasoning ?? "";
        const text = streamed.length > known.length ? streamed : known;
        return text.trim() ? flatRows(this.prose.rows(`thought:${step.id}`, text, room, true)) : [];
      },
      opened
    };
  }

  /** The turn's blocks; a turn with an opened group loads what the wire cut from it. */
  private rail(turn: TurnPresentationView, live: boolean, context: TurnContext): Row[][] {
    const opened = () => {
      context.opened();
      this.bodies.want(turn);
    };
    return railBlocks(this.bodies.of(turn), live, { ...context, opened });
  }

  /** A lone thought may be whole only on its message. */
  private keepThought(message: ChatMessage): void {
    const thoughts = message.turnPresentation?.steps.filter(isThinking) ?? [];
    if (thoughts.length !== 1 || !message.reasoning) return;
    this.streamed.set(thoughts[0]!.id, message.reasoning);
  }

  private messageBlocks(message: ChatMessage, context: TurnContext): Row[][] {
    const { width } = context;
    if (message.role === "tool") return [plainRows(outlineLines(message, width))];
    // A subagent's start notice repeats what its step row and the sidebar show.
    if (message.subAgentRun) return [];
    if (message.role === "system") return [plainRows(wrap(message.text, width).map(paint.muted))];
    this.keepThought(message);
    const turn = message.turnPresentation;
    const blocks = turn ? this.rail(storedRail(message, turn), false, context) : [];
    if (message.text.trim()) blocks.push(context.prose(message.id, message.text));
    for (const card of message.attachedCards ?? []) {
      blocks.push(plainRows(outlineLines(card, width)));
    }
    if (message.planApproval) {
      blocks.push(plainRows([paint.warning("Plan waiting for approval · /plan")]));
    }
    return blocks;
  }

  private userRows(message: ChatMessage, width: number): Row[] {
    const inner = width - 2 * INSET;
    const rows = wrap(message.text, inner);
    const files = [
      ...(message.documentAttachments?.map((file) => file.filename) ?? []),
      ...(message.attachmentPaths?.map((file) => file.split(/[\\/]/).at(-1) ?? file) ?? [])
    ];
    if (files.length) rows.push(paint.muted(fit(`⎘ ${files.join(", ")}`, inner)));
    return plainRows(band(rows, width));
  }

  private messageRows(message: ChatMessage, width: number): Row[] {
    const kept = this.drawn.get(message);
    const { revision } = this.source.folds;
    if (kept?.width === width && kept.revision === revision) return kept.rows;
    let open = false;
    const context = this.context(width - 2 * INSET, () => (open = true));
    const rows =
      message.role === "user"
        ? this.userRows(message, width)
        : placed(this.messageBlocks(message, context), width);
    if (!open) this.drawn.set(message, { revision, width, rows });
    return rows;
  }

  private liveRows(turn: TurnPresentationView | null, width: number): Row[] {
    const { streamingText, streamingReasoning, scalars } = this.source.view().stream;
    const compacting = scalars.generationPhase === "compacting";
    if (scalars.generating !== true && !turn && !streamingText && !compacting) {
      this.streamed.clear();
      return [];
    }
    const context = this.context(width - 2 * INSET, () => {});
    const thinks = Boolean(streamingReasoning) && !streamingText;
    const after = turn?.steps.length ?? 0;
    if (!thinks) this.thinking = null;
    else if (this.thinking?.after !== after) this.thinking = { since: context.now, after };
    const rail = liveRail(turn, thinks, this.thinking?.since ?? context.now);
    const running = rail.steps.findLast((step) => isThinking(step) && step.phase === "running");
    if (running && streamingReasoning) this.streamed.set(running.id, streamingReasoning);
    const working = scalars.generating === true && !streamingText;
    const blocks = this.rail(rail, working, context);
    if (streamingText) blocks.push(context.prose("streaming", streamingText));
    // A group that runs says so itself; after prose, or before the first step, nothing else does.
    const shown = rail.steps.length > 0 && rail.steps.at(-1)!.kind !== "answer";
    const words = waitingWords(this.source.view().stream, shown, context.now);
    if (words) {
      blocks.push(
        plainRows([fit(`${spinner(context.now)} ${shimmer(words, context.now)}`, width)])
      );
    }
    return placed(blocks, width);
  }

  private timelineRows(): TimelineRows {
    const { messages, liveTurn } = this.source.view().stream;
    if (this.timeline?.messages !== messages || this.timeline.liveTurn !== liveTurn) {
      this.timeline = { messages, liveTurn, rows: buildTimelineRows(messages, liveTurn) };
    }
    return this.timeline.rows;
  }

  render(width: number): string[] {
    const timeline = this.timelineRows();
    const older = this.source.view().stream.transcriptOlderAvailable;
    const rows = stacked([
      older ? plainRows([inset(paint.muted("↑ /older"))]) : [],
      ...timeline.rows.map((message) => this.messageRows(message, width)),
      this.liveRows(timeline.live, width)
    ]);
    rows.push({ text: "" });
    return this.pointer.draw(rows, width);
  }
}

/** Blocks as rows of the chat, none wider than it. */
const placed = (blocks: ReadonlyArray<readonly Row[]>, width: number): Row[] =>
  stacked(blocks).map((row) => ({
    ...row,
    text: row.code ? codeRow(row.code, row.text, width) : fit(inset(row.text), width)
  }));
