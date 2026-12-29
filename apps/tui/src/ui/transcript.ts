/** The conversation: stored messages, then the live turn and the streaming answer. */

import {
  Markdown,
  type Component,
  type MarkdownTheme,
  type TuiMouseEvent,
  type TuiMouseEventResult
} from "@earendil-works/pi-tui";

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
import { uiText } from "../../../tauri-gui/src/i18n/ui-text.js";

import type { Folds } from "./folds.js";
import { band, INSET, inset } from "./grid.js";
import { fit, padTo, wrap } from "./lines.js";
import { liveMark } from "./rail-group.js";
import { plainRows, stacked, type Row } from "./rows.js";
import { StepDetails } from "./step-details.js";
import { createHighlighter } from "./syntax.js";
import { markdownTheme, paint } from "./theme.js";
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
  private readonly markdown = new Map<string, Markdown>();
  private readonly details: StepDetails;
  private readonly bodies: TurnBodies;
  private readonly theme: MarkdownTheme;
  private drawn = new WeakMap<ChatMessage, Drawn>();
  private timeline: { messages: unknown; liveTurn: unknown; rows: TimelineRows } | null = null;
  /** What each thought of the running turn streamed: the wire keeps a preview once it is over. */
  private readonly streamed = new Map<string, string>();
  private thinkingSince: number | null = null;
  private hits: Array<Row["hit"]> = [];
  private hovered: string | null = null;

  constructor(private readonly source: TranscriptSource) {
    const highlightCode = createHighlighter(() => {
      this.invalidate();
      source.redraw();
    });
    this.theme = { ...markdownTheme, highlightCode };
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
    this.markdown.clear();
    this.drawn = new WeakMap();
  }

  /** The pointer is somewhere else. */
  leave(): void {
    if (this.hovered === null) return;
    this.hovered = null;
    this.source.redraw();
  }

  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    const hit = this.hits[event.y];
    if (event.type === "move") {
      if (!hit) return void this.leave();
      const render = this.hovered !== hit.key;
      this.hovered = hit.key;
      return { handled: true, render };
    }
    if (!hit || event.button !== "left") return undefined;
    if (event.type === "click") {
      this.source.hold();
      hit.click();
    }
    return event.type === "click" || event.type === "press" ? { handled: true } : undefined;
  }

  private prose(key: string, markdown: string, width: number, quiet = false): readonly string[] {
    // A terminal without hyperlinks would print the whole address behind a local file's name.
    const text = markdown.replace(/\[([^\]]+)\]\((?:<file:\/\/[^>]*>|file:\/\/[^)]*)\)/g, "$1");
    let block = this.markdown.get(key);
    if (!block) {
      block = new Markdown(text, 0, 0, this.theme, quiet ? { color: paint.muted } : undefined);
      this.markdown.set(key, block);
    } else {
      block.setText(text);
    }
    return block.render(width);
  }

  private context(width: number, opened: () => void): TurnContext {
    const tools = toolRows(this.source.view().stream.messages);
    return {
      width,
      now: Date.now(),
      waiting: this.source.waiting(),
      folds: this.source.folds,
      messageFor: (id) => tools.get(id),
      details: this.details,
      prose: (key, markdown) => this.prose(key, markdown, width),
      thought: (step, room) => {
        const streamed = this.streamed.get(step.id) ?? "";
        const known = step.reasoning ?? "";
        const text = streamed.length > known.length ? streamed : known;
        return text.trim() ? this.prose(`thought:${step.id}`, text, room, true) : [];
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
    if (message.text.trim()) blocks.push(plainRows(context.prose(message.id, message.text)));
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
    if (scalars.generating !== true && !turn && !streamingText) {
      this.streamed.clear();
      return [];
    }
    const context = this.context(width - 2 * INSET, () => {});
    const thinks = Boolean(streamingReasoning) && !streamingText;
    this.thinkingSince = thinks ? (this.thinkingSince ?? context.now) : null;
    const rail = liveRail(turn, thinks, this.thinkingSince ?? context.now);
    const running = rail.steps.findLast((step) => isThinking(step) && step.phase === "running");
    if (running && streamingReasoning) this.streamed.set(running.id, streamingReasoning);
    const working = scalars.generating === true && !streamingText;
    const blocks = this.rail(rail, working, context);
    if (streamingText) blocks.push(plainRows(context.prose("streaming", streamingText)));
    // A group that runs says so itself; after prose, or before the first step, nothing else does.
    if (working && (!rail.steps.length || rail.steps.at(-1)!.kind === "answer")) {
      const label = paint.muted(uiText("chat.turn.working"));
      blocks.push(plainRows([`${liveMark(context.waiting, context.now)} ${label}`]));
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
    this.hits = rows.map((row) => row.hit);
    return rows.map(({ text, hit }) =>
      hit && hit.key === this.hovered ? paint.band(padTo(text, width)) : text
    );
  }
}

/** Blocks as rows of the chat, none wider than it. */
const placed = (blocks: ReadonlyArray<readonly Row[]>, width: number): Row[] =>
  stacked(blocks).map((row) => ({ ...row, text: fit(inset(row.text), width) }));
