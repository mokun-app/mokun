/**
 * SSE line tokenizer shared by every streaming gateway (OpenAI-compatible,
 * Responses, Anthropic, Gemini): byte stream → events. The parser modules turn
 * events into chunks. Each gateway flushes the tail with `end()` at EOF.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";

export type SseEvent = {
  eventType: string;
  payload: string;
  /** `JSON.parse(payload)` when the tokenizer already parsed it to find the payload's end. */
  json?: unknown;
  /** The body was this one JSON object, not a stream. */
  wholeBody?: true;
};

const LINE_TERMINATOR_RE = /\r\n|\n|\r/g;

/** Tokenizes a raw SSE byte stream into `{eventType, payload}` events across chunk boundaries. */
export class SseEventStream {
  /** Pieces of the line still waiting for its terminator. */
  private partial: string[] = [];
  /** The last line ended in "\r": a "\n" opening the next text belongs to it. */
  private skipLf = false;
  private currentEventType = "";
  private dataLines: string[] = [];
  private doneSentinel = false;
  /** Lines before the first SSE field: the body of a server that ignored `stream: true`. */
  private bareLines: string[] | undefined = [];

  /** True once the OpenAI-style `data: [DONE]` terminator arrived. */
  get sawDoneSentinel(): boolean {
    return this.doneSentinel;
  }

  /**
   * End of body: a final line the server sent without a trailing newline, and
   * an event the server never closed with a blank line, are still events (they
   * may be the terminal `finish_reason` chunk or `[DONE]`). A body that never
   * used an SSE field and is one JSON object is delivered as a single event.
   */
  end(trailingText = ""): SseEvent[] {
    const events = this.feed(trailingText);
    if (this.partial.length > 0) events.push(...this.feed("\n"));
    events.push(...this.dispatch());
    const bare = this.bareLines?.join("\n").trim();
    this.bareLines = undefined;
    const parsed = bare ? parseJson(bare) : undefined;
    if (parsed && typeof parsed.value === "object" && parsed.value !== null) {
      events.push({ eventType: "", payload: bare!, json: parsed.value, wholeBody: true });
    }
    return events;
  }

  /**
   * Feed newly-decoded text; returns the events completed so far. Lines end in
   * `\n`, `\r\n` or a bare `\r`; an event is its `data:` lines joined by `\n`
   * and ends at a blank line. Handles the standard format (`data: {...}`) and
   * LM Studio's `event: <type>\ndata: {...}`. Only the new text is searched
   * for terminators; the unfinished line stays in pieces until it ends.
   */
  feed(text: string): SseEvent[] {
    const events: SseEvent[] = [];
    let pos = this.skipLf && text.startsWith("\n") ? 1 : 0;
    if (text !== "") this.skipLf = false;
    LINE_TERMINATOR_RE.lastIndex = pos;
    for (let m = LINE_TERMINATOR_RE.exec(text); m; m = LINE_TERMINATOR_RE.exec(text)) {
      const line = [...this.partial, text.slice(pos, m.index)].join("").trimEnd();
      this.partial = [];
      pos = m.index + m[0].length;
      // A "\r" ending the text may be half of "\r\n": the line is complete, the "\n" is dropped.
      this.skipLf = m[0] === "\r" && pos === text.length;
      if (line === "") events.push(...this.dispatch());
      else {
        const event = this.readField(line);
        if (event) events.push(event);
      }
    }
    if (pos < text.length) this.partial.push(text.slice(pos));
    return events;
  }

  /**
   * A `data:` payload that is complete JSON (alone, or joined with the lines
   * before it) is delivered at once, so a server that never sends blank lines
   * streams live; only an incomplete payload waits for its following lines.
   */
  private readField(line: string): SseEvent | undefined {
    if (this.bareLines && /^(event|data|id|retry):|^:/.test(line)) this.bareLines = undefined;
    this.bareLines?.push(line);
    if (line.startsWith("event:")) {
      this.currentEventType = line.slice(6).trim();
      return undefined;
    }
    if (!line.startsWith("data:")) return undefined;
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") this.doneSentinel = true;
    if (!payload || payload === "[DONE]") return undefined;
    const joined = this.dataLines.length === 0 ? payload : [...this.dataLines, payload].join("\n");
    const parsed = parseJson(joined);
    if (parsed) {
      this.dataLines = [];
      return { eventType: this.currentEventType, payload: joined, json: parsed.value };
    }
    this.dataLines.push(payload);
    return undefined;
  }

  /** Close the event being read: its data lines are one payload. */
  private dispatch(): SseEvent[] {
    const lines = this.dataLines;
    const eventType = this.currentEventType;
    this.dataLines = [];
    this.currentEventType = "";
    if (lines.length === 0) return [];
    const joined = lines.join("\n");
    if (lines.length === 1) return [{ eventType, payload: joined }];
    const parsed = parseJson(joined);
    if (parsed) return [{ eventType, payload: joined, json: parsed.value }];
    // A server that skips the blank line between events: each line stands alone.
    return lines.map((payload) => ({ eventType, payload }));
  }
}

function parseJson(text: string): { value: unknown } | undefined {
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    noteSuppressedError("sse-event-stream.parseJson", error, "probe");
    return undefined;
  }
}
