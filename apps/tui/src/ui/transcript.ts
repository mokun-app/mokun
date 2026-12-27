/** The conversation: stored messages, then the live turn and the streaming answer. */

import { Markdown, type Component } from "@earendil-works/pi-tui";

import { readChatMessage, type ChatMessage } from "../../../tauri-gui/src/domain/presentation.js";
import { readTurnStep } from "../../../tauri-gui/src/domain/presentation-step.js";
import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";

import { wrap, fit, padTo } from "./lines.js";
import { stepLines, type StepExtras } from "./steps.js";
import { markdownTheme, paint } from "./theme.js";

export interface TranscriptSource {
  view(): ChatStoreView;
  expanded(): boolean;
  /** Shown while the conversation is empty. */
  welcome(): string[];
}

export class Transcript implements Component {
  private readonly markdown = new Map<string, Markdown>();

  constructor(private readonly source: TranscriptSource) {}

  invalidate(): void {
    this.markdown.clear();
  }

  private answer(key: string, markdown: string, width: number): readonly string[] {
    // A terminal without hyperlinks would print the whole address behind a local file's name.
    const text = markdown.replace(/\[([^\]]+)\]\(file:\/\/[^)]*\)/g, "$1");
    let block = this.markdown.get(key);
    if (!block) {
      block = new Markdown(text, 0, 0, markdownTheme);
      this.markdown.set(key, block);
    } else {
      block.setText(text);
    }
    return block.render(width);
  }

  private extrasByCall(messages: ChatMessage[]): Map<string, StepExtras> {
    const extras = new Map<string, StepExtras>();
    for (const message of messages) {
      if (message.role !== "tool" || !message.toolCallId) continue;
      const diff = message.presentation?.diff;
      const output = message.presentation?.detail?.output?.preview;
      extras.set(message.toolCallId, {
        ...(diff ? { diff } : {}),
        ...(output ? { output } : {})
      });
    }
    return extras;
  }

  private messageLines(
    message: ChatMessage,
    extras: Map<string, StepExtras>,
    width: number
  ): string[] {
    // A subagent's start notice repeats what its step row and the sidebar show.
    if (message.audience === "control" || message.role === "tool" || message.subAgentRun) return [];
    if (message.role === "user") {
      const rows = wrap(message.text, width - 2);
      const files = message.documentAttachments?.map((file) => file.filename) ?? [];
      if (files.length) rows.push(paint.muted(fit(`⎘ ${files.join(", ")}`, width - 2)));
      return ["", ...rows.map((row) => paint.accent("▌ ") + paint.userBand(padTo(row, width - 2)))];
    }
    if (message.role === "system") {
      return ["", ...wrap(message.text, width, "  ").map(paint.muted)];
    }
    const rows: string[] = [];
    for (const step of message.turnPresentation?.steps ?? []) {
      const extra = step.toolCallId ? extras.get(step.toolCallId) : undefined;
      rows.push(...stepLines(step, width, this.source.expanded(), extra));
    }
    if (message.text.trim()) {
      if (rows.length) rows.push("");
      rows.push(...this.answer(message.id, message.text, width));
    }
    if (message.planApproval) rows.push("", paint.warning("Plan waiting for approval · /plan"));
    return rows.length ? ["", ...rows] : [];
  }

  private liveLines(view: ChatStoreView, extras: Map<string, StepExtras>, width: number): string[] {
    const { liveTurn, streamingText, streamingReasoning, scalars } = view.stream;
    const rows: string[] = [];
    for (const raw of liveTurn?.steps ?? []) {
      const step = readTurnStep(raw);
      if (!step) continue;
      const extra = step.toolCallId ? extras.get(step.toolCallId) : undefined;
      rows.push(...stepLines(step, width, this.source.expanded(), extra));
    }
    if (streamingReasoning && !streamingText) {
      const thought = wrap(streamingReasoning.trimEnd(), width, "  ");
      rows.push(...(this.source.expanded() ? thought : thought.slice(-3)).map(paint.muted));
    }
    if (streamingText) rows.push("", ...this.answer("streaming", streamingText, width));
    if (scalars.generating === true && !rows.length) rows.push(paint.muted("● …"));
    return rows.length ? ["", ...rows] : [];
  }

  render(width: number): string[] {
    const view = this.source.view();
    const messages = view.stream.messages
      .map((raw) => readChatMessage(raw))
      .filter((message): message is ChatMessage => message !== null);
    const extras = this.extrasByCall(messages);
    const rows = messages.flatMap((message) => this.messageLines(message, extras, width));
    rows.push(...this.liveLines(view, extras, width));
    if (!rows.length) return this.source.welcome().map((row) => fit(row, width));
    if (view.stream.transcriptOlderAvailable) rows.unshift(paint.muted("↑ /older"));
    return rows.map((row) => fit(row, width));
  }
}
