import { describe, expect, it } from "vitest";
import { createSseParseState, parseSseEventToChunks } from "./openai-stream-parser.js";
import { SseEventStream, type SseEvent } from "./sse-event-stream.js";

type Plain = { eventType: string; payload: string };

/** Events without the parsed-JSON side channel, which has its own test. */
function plain(events: SseEvent[]): Plain[] {
  return events.map(({ eventType, payload }) => ({ eventType, payload }));
}

function collect(parts: string[], tail = ""): Plain[] {
  const stream = new SseEventStream();
  const events = parts.flatMap((part) => stream.feed(part));
  return plain([...events, ...stream.end(tail)]);
}

describe("SseEventStream", () => {
  it("joins the data lines of one event with a newline", () => {
    const events = collect(['data: {"a":\n', "data: 1}\n\n"]);
    expect(events).toEqual([{ eventType: "", payload: '{"a":\n1}' }]);
    expect(JSON.parse(events[0]!.payload)).toEqual({ a: 1 });
  });

  it("splits data lines that stand alone when the server skips the blank line", () => {
    const events = collect(['data: {"a":1}\ndata: {"b":2}\n\n']);
    expect(events.map((e) => e.payload)).toEqual(['{"a":1}', '{"b":2}']);
  });

  it("reads CRLF, bare CR and a CRLF split across chunks", () => {
    const crlf = collect(['data: {"a":1}\r\n\r\ndata: {"b":2}\r\n\r\n']);
    const bareCr = collect(['data: {"a":1}\r\rdata: {"b":2}\r\r']);
    const split = collect(['data: {"a":1}\r', "\n\r", '\ndata: {"b":2}\r', "\n\r\n"]);
    for (const events of [crlf, bareCr, split]) {
      expect(events.map((e) => e.payload)).toEqual(['{"a":1}', '{"b":2}']);
    }
  });

  it("carries the event type of the event it belongs to", () => {
    const events = collect([
      'event: response.output_text.delta\ndata: {"d":"x"}\n\n',
      'data: {"d":"y"}\n\n'
    ]);
    expect(events).toEqual([
      { eventType: "response.output_text.delta", payload: '{"d":"x"}' },
      { eventType: "", payload: '{"d":"y"}' }
    ]);
  });

  it("delivers each event at feed() time from a server that never sends blank lines", () => {
    const stream = new SseEventStream();
    expect(plain(stream.feed('data: {"a":1}\n'))).toEqual([{ eventType: "", payload: '{"a":1}' }]);
    expect(plain(stream.feed('data: {"b":2}\n'))).toEqual([{ eventType: "", payload: '{"b":2}' }]);
    expect(stream.feed('data: {"c":\n')).toEqual([]);
    expect(plain(stream.feed("data: 3}\n"))).toEqual([{ eventType: "", payload: '{"c":\n3}' }]);
    expect(stream.end()).toEqual([]);
  });

  it("flushes an unterminated final event and notes the DONE sentinel", () => {
    const stream = new SseEventStream();
    expect(plain(stream.feed('data: {"a":1}\n\ndata: {"b":2}'))).toEqual([
      { eventType: "", payload: '{"a":1}' }
    ]);
    expect(plain(stream.end("\n"))).toEqual([{ eventType: "", payload: '{"b":2}' }]);

    const done = new SseEventStream();
    expect(done.feed("data: [DONE]\n\n")).toEqual([]);
    expect(done.sawDoneSentinel).toBe(true);
  });

  it("ignores comment lines and empty events", () => {
    expect(collect([": keep-alive\n\n", "event: ping\n\n", 'data: {"a":1}\n\n'])).toEqual([
      { eventType: "", payload: '{"a":1}' }
    ]);
  });

  it("hands over the parsed value for complete JSON and none for other payloads", () => {
    const stream = new SseEventStream();
    const whole = stream.feed('data: {"a":[1,2]}\n');
    expect(whole[0]!.json).toEqual({ a: [1, 2] });
    expect(JSON.parse(whole[0]!.payload)).toEqual(whole[0]!.json);

    const joined = [...stream.feed('data: {"c":\n'), ...stream.feed("data: 3}\n")];
    expect(joined[0]!.json).toEqual({ c: 3 });

    const text = [...stream.feed("data: not json\n\n")];
    expect(text).toHaveLength(1);
    expect(text[0]!.payload).toBe("not json");
    expect(text[0]!.json).toBeUndefined();
  });

  it("yields the same chunks whether or not the parser reuses the tokenizer's parse", () => {
    const wire = [
      'data: {"choices":[{"index":0,"delta":{"content":"Hel"},"finish_reason":null}]}\n\n',
      'data: {"choices":[{"index":0,"delta":{"content":"lo"},"finish_reason":null}]}\n\n',
      'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"!"}\n\n',
      'data: {"choices":[{"index":0,"delta":{"reasoning":"hmm"},"finish_reason":null}],\n',
      'data: "usage":{"completion_tokens":3}}\n\n',
      "data: plain text line\n\n",
      'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n'
    ].join("");
    const stream = new SseEventStream();
    const events = [...stream.feed(wire), ...stream.end()];
    expect(events.filter((event) => event.json !== undefined).length).toBeGreaterThan(3);
    const withParse = createSseParseState();
    const withoutParse = createSseParseState();
    const reused = events.flatMap((e) =>
      parseSseEventToChunks(e.eventType, e.payload, withParse, undefined, e.json)
    );
    const reparsed = events.flatMap((e) =>
      parseSseEventToChunks(e.eventType, e.payload, withoutParse)
    );
    expect(reused).toEqual(reparsed);
    expect(reused.length).toBeGreaterThan(3);
    expect(withParse).toEqual(withoutParse);
  });
});

describe("SseEventStream chunking", () => {
  const body = 'event: a\r\ndata: {"a":1}\r\r\ndata: {"b":\n2}\n\ndata: {"c":3}\r\rdata: [DONE]\n';

  it("yields the same events whatever the chunk boundaries", () => {
    const whole = collect([body]);
    for (let size = 1; size <= 9; size++) {
      const parts: string[] = [];
      for (let i = 0; i < body.length; i += size) parts.push(body.slice(i, i + size));
      expect(collect(parts)).toEqual(whole);
    }
  });

  it("scans one huge line fed in tiny chunks in linear time", () => {
    const stream = new SseEventStream();
    const started = performance.now();
    stream.feed('data: {"blob":"');
    for (let i = 0; i < 8_192; i++) stream.feed("x".repeat(128));
    const events = [...stream.feed('"}\n\n'), ...stream.end()];
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0]!.payload).blob).toHaveLength(8_192 * 128);
  });

  it("delivers a pretty-printed JSON body without SSE fields as one event at the end", () => {
    const body = '{\n  "error": {\n    "message": "nope"\n  }\n}\n';
    const stream = new SseEventStream();
    expect(stream.feed(body)).toEqual([]);
    const events = stream.end();
    expect(events).toHaveLength(1);
    expect(events[0]!.json).toEqual({ error: { message: "nope" } });
  });

  it("does not treat stray lines before the first SSE field as a body", () => {
    const events = collect(['{"a":1}\n', 'data: {"b":2}\n\n']);
    expect(events).toEqual([{ eventType: "", payload: '{"b":2}' }]);
  });
});
