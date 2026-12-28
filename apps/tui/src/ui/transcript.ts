/** The conversation: stored messages, then the live turn and the streaming answer. */

import { Markdown, type Component, type MarkdownTheme } from "@earendil-works/pi-tui";

import type { ChatMessage, ChatStepView } from "../../../tauri-gui/src/domain/presentation.js";
import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";

import { bar, wrap, fit } from "./lines.js";
import { StepDetails } from "./step-details.js";
import { createHighlighter } from "./syntax.js";
import { markdownTheme, paint } from "./theme.js";
import {
  buildTimelineRows,
  outlineLines,
  railLines,
  rowRail,
  toolRows,
  type TurnContext
} from "./turn.js";

export interface TranscriptSource {
  view(): ChatStoreView;
  expanded(): boolean;
  /** The runtime's `fetchMessageDetails` result for one row of the shown chat. */
  details(messageId: string): Promise<unknown>;
  redraw(): void;
}

export class Transcript implements Component {
  private readonly markdown = new Map<string, Markdown>();
  private readonly details: StepDetails;
  private readonly theme: MarkdownTheme;

  constructor(private readonly source: TranscriptSource) {
    const highlightCode = createHighlighter(() => {
      this.markdown.clear();
      source.redraw();
    });
    this.theme = { ...markdownTheme, highlightCode };
    this.details = new StepDetails(
      (id) => source.details(id),
      () => source.redraw()
    );
  }

  invalidate(): void {
    this.markdown.clear();
  }

  private answer(key: string, markdown: string, width: number): readonly string[] {
    // A terminal without hyperlinks would print the whole address behind a local file's name.
    const text = markdown.replace(/\[([^\]]+)\]\(file:\/\/[^)]*\)/g, "$1");
    let block = this.markdown.get(key);
    if (!block) {
      block = new Markdown(text, 0, 0, this.theme);
      this.markdown.set(key, block);
    } else {
      block.setText(text);
    }
    return block.render(width);
  }

  private messageLines(message: ChatMessage, context: TurnContext): string[] {
    const { width } = context;
    if (message.role === "tool") return outlineLines(message, width);
    // A subagent's start notice repeats what its step row and the sidebar show.
    if (message.subAgentRun) return [];
    if (message.role === "user") {
      const rows = wrap(message.text, width - 6);
      const files = message.documentAttachments?.map((file) => file.filename) ?? [];
      if (files.length) rows.push(paint.muted(fit(`⎘ ${files.join(", ")}`, width - 6)));
      return ["", ...rows.map((row) => bar(row, width))];
    }
    if (message.role === "system") {
      return ["", ...wrap(message.text, width, "  ").map(paint.muted)];
    }
    const rows = rowRail(message, context);
    if (message.text.trim()) {
      if (rows.length) rows.push("");
      rows.push(...context.prose(message.id, message.text));
    }
    for (const card of message.attachedCards ?? []) rows.push(...outlineLines(card, width));
    if (message.planApproval) rows.push("", paint.warning("Plan waiting for approval · /plan"));
    return rows.length ? ["", ...rows] : [];
  }

  private liveLines(steps: readonly ChatStepView[], context: TurnContext): string[] {
    const { streamingText, streamingReasoning, scalars } = this.source.view().stream;
    const rows = railLines(steps, context);
    if (streamingReasoning && !streamingText) {
      const thought = wrap(streamingReasoning.trimEnd(), context.width, "  ");
      rows.push(...(context.expanded ? thought : thought.slice(-3)).map(paint.muted));
    }
    if (streamingText) rows.push("", ...context.prose("streaming", streamingText));
    if (scalars.generating === true && !rows.length) rows.push(paint.muted("● …"));
    return rows.length ? ["", ...rows] : [];
  }

  render(width: number): string[] {
    const view = this.source.view();
    const timeline = buildTimelineRows(view.stream.messages, view.stream.liveTurn);
    const tools = toolRows(view.stream.messages);
    const context: TurnContext = {
      width,
      expanded: this.source.expanded(),
      messageFor: (id) => tools.get(id),
      details: this.details,
      prose: (key, markdown) => this.answer(key, markdown, width)
    };
    const rows = timeline.rows.flatMap((message) => this.messageLines(message, context));
    rows.push(...this.liveLines(timeline.live?.steps ?? [], context));
    if (view.stream.transcriptOlderAvailable) rows.unshift(paint.muted("↑ /older"));
    return rows.map((row) => fit(row, width));
  }
}
