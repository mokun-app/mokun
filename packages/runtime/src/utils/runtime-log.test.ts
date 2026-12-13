import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatRuntimeLogLine,
  installRuntimeLogStamp,
  logRuntimeEvent,
  resolveRuntimeLogFormat,
  type RuntimeLogStream
} from "./runtime-log.js";

const BASE = { ts: "2026-10-20T08:15:30.123Z", pid: 18064, role: "gui-server:chat" };

describe("formatRuntimeLogLine", () => {
  it("prefixes a text line with timestamp, pid and role", () => {
    expect(formatRuntimeLogLine({ ...BASE, line: "[gui-server] boot started x=1" }, "text")).toBe(
      "2026-10-20T08:15:30.123Z pid=18064 gui-server:chat [gui-server] boot started x=1"
    );
  });

  it("splits the leading tag out of a line in JSONL", () => {
    const out = JSON.parse(
      formatRuntimeLogLine({ ...BASE, line: "[gui-server] boot started x=1" }, "jsonl")
    );
    expect(out).toEqual({ ...BASE, tag: "gui-server", msg: "boot started x=1" });
  });

  it("omits the tag when the line has none and keeps only the first tag", () => {
    expect(JSON.parse(formatRuntimeLogLine({ ...BASE, line: "plain words" }, "jsonl"))).toEqual({
      ...BASE,
      msg: "plain words"
    });
    expect(
      JSON.parse(formatRuntimeLogLine({ ...BASE, line: "[a] [b] rest" }, "jsonl"))
    ).toMatchObject({ tag: "a", msg: "[b] rest" });
  });

  it("renders event fields as k=v, quoting values with whitespace or quotes", () => {
    const line = formatRuntimeLogLine(
      {
        ...BASE,
        tag: "session-timing",
        msg: "open.scope 12ms",
        fields: {
          session: "abc",
          note: "two words",
          q: 'say "hi"',
          empty: "",
          n: 3,
          skip: undefined
        }
      },
      "text"
    );
    expect(line).toBe(
      `${BASE.ts} pid=18064 gui-server:chat [session-timing] open.scope 12ms session=abc note="two words" q="say \\"hi\\"" empty="" n=3`
    );
  });

  it("puts event fields into JSONL keys and renames reserved ones", () => {
    const out = JSON.parse(
      formatRuntimeLogLine(
        { ...BASE, tag: "event-loop-lag", msg: "250ms", fields: { maxMs: 250, ts: "x" } },
        "jsonl"
      )
    );
    expect(out).toEqual({ ...BASE, tag: "event-loop-lag", msg: "250ms", maxMs: 250, _ts: "x" });
  });

  it("keeps an event message on one physical line", () => {
    const line = formatRuntimeLogLine({ ...BASE, tag: "t", msg: "a\nb" }, "text");
    expect(line).not.toContain("\n");
  });
});

describe("resolveRuntimeLogFormat", () => {
  it("is jsonl only for MOKUN_LOG_FORMAT=jsonl", () => {
    expect(resolveRuntimeLogFormat({ MOKUN_LOG_FORMAT: "jsonl" })).toBe("jsonl");
    expect(resolveRuntimeLogFormat({ MOKUN_LOG_FORMAT: "text" })).toBe("text");
    expect(resolveRuntimeLogFormat({})).toBe("text");
  });
});

interface FakeStream extends RuntimeLogStream {
  writes: string[];
}

function fakeStream(): FakeStream {
  const writes: string[] = [];
  const stream: FakeStream = {
    writes,
    write(chunk, encodingOrCb, cb) {
      writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
      const done = typeof encodingOrCb === "function" ? encodingOrCb : cb;
      done?.(null);
      return true;
    }
  };
  return stream;
}

describe("installRuntimeLogStamp", () => {
  let uninstall: (() => void) | undefined;
  afterEach(() => {
    uninstall?.();
    uninstall = undefined;
    vi.restoreAllMocks();
  });

  function install(stream: FakeStream, format: "text" | "jsonl" = "text"): void {
    uninstall = installRuntimeLogStamp({
      role: "gui-server:chat",
      format,
      stream,
      now: () => new Date(BASE.ts),
      pid: BASE.pid
    });
  }

  it("writes exactly one stamped write per complete line", () => {
    const stream = fakeStream();
    install(stream);
    stream.write("[a] one\n[b] two\n");
    expect(stream.writes).toEqual([
      `${BASE.ts} pid=18064 gui-server:chat [a] one\n`,
      `${BASE.ts} pid=18064 gui-server:chat [b] two\n`
    ]);
  });

  it("scrubs secrets from a provider error line and from a structured event, in both formats", () => {
    const text = fakeStream();
    install(text);
    text.write("[provider] 401 Incorrect key: Bearer abcDEF123456789xyz for request\n");
    logRuntimeEvent("provider", "failed", { detail: "api_key=sk-invented1234567890abcd" });
    expect(text.writes.join("")).not.toMatch(/abcDEF123456789xyz|invented1234567890abcd/);
    expect(text.writes[0]).toContain("<SECRET>");
    uninstall?.();

    const jsonl = fakeStream();
    install(jsonl, "jsonl");
    jsonl.write('[provider] body {"api_key": "sk-invented1234567890abcd"}\n');
    const line = jsonl.writes[0]!.trimEnd();
    expect(line).not.toContain("invented1234567890abcd");
    expect(() => JSON.parse(line)).not.toThrow();
  });

  it("holds a partial line until its newline", () => {
    const stream = fakeStream();
    install(stream);
    stream.write("[a] par");
    expect(stream.writes).toEqual([]);
    stream.write("tial\r\nnext");
    expect(stream.writes).toEqual([`${BASE.ts} pid=18064 gui-server:chat [a] partial\n`]);
  });

  it("decodes Buffer chunks and multi-byte characters split across writes", () => {
    const stream = fakeStream();
    install(stream);
    const bytes = Buffer.from("[a] größe\n", "utf8");
    stream.write(bytes.subarray(0, 7));
    stream.write(new Uint8Array(bytes.subarray(7)));
    expect(stream.writes).toEqual([`${BASE.ts} pid=18064 gui-server:chat [a] größe\n`]);
  });

  it("honors a string encoding", () => {
    const stream = fakeStream();
    install(stream);
    stream.write(Buffer.from("[a] hex\n").toString("hex"), "hex");
    expect(stream.writes).toEqual([`${BASE.ts} pid=18064 gui-server:chat [a] hex\n`]);
  });

  it("hands the callback to the last underlying write only", () => {
    const stream = fakeStream();
    const seen: Array<{ text: string; hasCb: boolean }> = [];
    const base = stream.write;
    stream.write = (chunk, encodingOrCb, cb) => {
      seen.push({ text: String(chunk), hasCb: typeof (encodingOrCb ?? cb) === "function" });
      return base.call(stream, chunk, encodingOrCb as never, cb);
    };
    install(stream);
    const cb = vi.fn();
    stream.write("x\ny\n", "utf8", cb);
    expect(seen.map((entry) => entry.hasCb)).toEqual([false, true]);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("calls the callback on the next tick when nothing was written", async () => {
    const stream = fakeStream();
    install(stream);
    const cb = vi.fn();
    stream.write("partial", cb);
    expect(cb).not.toHaveBeenCalled();
    await new Promise((resolve) => process.nextTick(resolve));
    expect(cb).toHaveBeenCalledTimes(1);
    expect(stream.writes).toEqual([]);
  });

  it("flushes a pending partial line on uninstall", () => {
    const stream = fakeStream();
    install(stream);
    stream.write("[a] tail");
    uninstall?.();
    uninstall = undefined;
    expect(stream.writes).toEqual([`${BASE.ts} pid=18064 gui-server:chat [a] tail\n`]);
  });

  it("restores the stream's own write on uninstall", () => {
    const stream = fakeStream();
    const original = stream.write;
    install(stream);
    expect(stream.write).not.toBe(original);
    uninstall?.();
    uninstall = undefined;
    expect(stream.write).toBe(original);
  });

  it("is idempotent", () => {
    const stream = fakeStream();
    install(stream);
    const wrapped = stream.write;
    const second = installRuntimeLogStamp({ role: "other", stream });
    expect(stream.write).toBe(wrapped);
    expect(second).toBe(uninstall);
  });

  it("writes JSONL records in jsonl format", () => {
    const stream = fakeStream();
    install(stream, "jsonl");
    stream.write("[gui-server] hello\n");
    expect(JSON.parse(stream.writes[0] ?? "")).toEqual({
      ...BASE,
      tag: "gui-server",
      msg: "hello"
    });
  });

  it("never throws when the underlying write throws", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const stream = fakeStream();
    stream.write = (): boolean => {
      throw new Error("EPIPE");
    };
    install(stream);
    expect(stream.write("x\n")).toBe(false);
  });
});

describe("logRuntimeEvent", () => {
  afterEach(() => vi.restoreAllMocks());

  it("writes the plain line to stderr when no stamp is installed", () => {
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    logRuntimeEvent("session-timing", "open.scope 12ms", { session: "abc", note: "a b" });
    expect(spy).toHaveBeenCalledWith('[session-timing] open.scope 12ms session=abc note="a b"\n');
  });

  it("hands the record to an installed stamp as data", () => {
    const stream = fakeStream();
    const off = installRuntimeLogStamp({
      role: "gui-server:chat",
      format: "jsonl",
      stream,
      now: () => new Date(BASE.ts),
      pid: BASE.pid
    });
    try {
      logRuntimeEvent("event-loop-lag", "250ms", { maxMs: 250 });
      expect(stream.writes).toHaveLength(1);
      expect(JSON.parse(stream.writes[0] ?? "")).toEqual({
        ...BASE,
        tag: "event-loop-lag",
        msg: "250ms",
        maxMs: 250
      });
    } finally {
      off();
    }
  });
});
