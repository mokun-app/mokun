/**
 * The one owner of what a runtime stderr line looks like.
 *
 * The GUI host pipes stderr into `runtime.log`; `installRuntimeLogStamp` wraps
 * the stream once, so every `console.error` / `console.warn` line (and
 * `logRuntimeEvent`) carries a timestamp, pid and role and a latency outlier
 * can be lined up with whatever else ran at that moment. Call sites keep
 * writing `[tag] message` — nothing is migrated.
 *
 * Text:  `<ISO ts> pid=<pid> <role> <original line>`
 * JSONL (`MOKUN_LOG_FORMAT=jsonl`): `{"ts","pid","role","tag"?,"msg",...fields}`
 */

import { StringDecoder } from "node:string_decoder";
import { redactSecretText } from "./redaction.js";
import { noteSuppressedError } from "./unknown-error.js";

export type RuntimeLogFormat = "text" | "jsonl";

export type RuntimeLogFields = Record<string, string | number | boolean | undefined>;

interface RuntimeLogStamp {
  ts: string;
  pid: number;
  role: string;
}

/** A finished line (`line`) or a structured event (`tag` + `msg` + `fields`). */
export type RuntimeLogRecord = RuntimeLogStamp &
  ({ line: string } | { tag?: string; msg: string; fields?: RuntimeLogFields });

const FORMAT_ENV = "MOKUN_LOG_FORMAT";
const LEADING_TAG = /^\[([^\]\s]+)\] ?/;
const RESERVED_KEYS = new Set(["ts", "pid", "role", "tag", "msg"]);

export function resolveRuntimeLogFormat(env: NodeJS.ProcessEnv = process.env): RuntimeLogFormat {
  return env[FORMAT_ENV] === "jsonl" ? "jsonl" : "text";
}

function renderFieldValue(value: string | number | boolean): string {
  const text = String(value);
  return text === "" || /[\s"]/.test(text) ? JSON.stringify(text) : text;
}

/** `[tag] message k=v k2=v2` — the line a structured event reads as in text mode. */
function renderPlainEvent(tag: string | undefined, msg: string, fields?: RuntimeLogFields): string {
  const pairs = Object.entries(fields ?? {}).flatMap(([key, value]) =>
    value === undefined ? [] : [`${key}=${renderFieldValue(value)}`]
  );
  const head = tag ? `[${tag}] ${msg}` : msg;
  // A stamped record is one physical line.
  return [head.replace(/\r?\n/g, " "), ...pairs].join(" ");
}

function splitTag(line: string): { tag?: string; msg: string } {
  const match = LEADING_TAG.exec(line);
  return match?.[1] ? { tag: match[1], msg: line.slice(match[0].length) } : { msg: line };
}

/** One record as one line, without the trailing newline. Pure. */
export function formatRuntimeLogLine(record: RuntimeLogRecord, format: RuntimeLogFormat): string {
  const { tag, msg, fields } =
    "line" in record
      ? { ...splitTag(record.line), fields: undefined }
      : { tag: record.tag, msg: record.msg, fields: record.fields };
  if (format === "jsonl") {
    const out: Record<string, unknown> = { ts: record.ts, pid: record.pid, role: record.role };
    if (tag) out.tag = tag;
    out.msg = msg;
    for (const [key, value] of Object.entries(fields ?? {})) {
      out[RESERVED_KEYS.has(key) ? `_${key}` : key] = value;
    }
    return JSON.stringify(out);
  }
  const body = "line" in record ? record.line : renderPlainEvent(tag, msg, fields);
  return `${record.ts} pid=${record.pid} ${record.role}${body ? ` ${body}` : ""}`;
}

type WriteCallback = (error?: Error | null) => void;

/** The part of a stream the stamp wraps (`process.stderr`, or a fake in tests). */
export interface RuntimeLogStream {
  write(
    chunk: string | Uint8Array,
    encoding?: BufferEncoding | WriteCallback,
    cb?: WriteCallback
  ): boolean;
}

export interface RuntimeLogStampOptions {
  role: string;
  /** Defaults to `MOKUN_LOG_FORMAT`. */
  format?: RuntimeLogFormat;
  stream?: RuntimeLogStream;
  now?: () => Date;
  pid?: number;
}

interface ActiveStamp {
  emit(event: { tag: string; msg: string; fields?: RuntimeLogFields }): void;
  uninstall: () => void;
}

let active: ActiveStamp | undefined;

/** Turns written chunks into complete lines; a partial line waits for its newline. */
function createLineSplitter(): {
  push(chunk: string | Uint8Array, encoding?: BufferEncoding): string[];
  drain(): string;
} {
  const decoder = new StringDecoder("utf8");
  let pending = "";
  return {
    push(chunk, encoding) {
      const text =
        typeof chunk !== "string"
          ? decoder.write(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength))
          : encoding && encoding !== "utf8"
            ? Buffer.from(chunk, encoding).toString("utf8")
            : chunk;
      const parts = (pending + text).split("\n");
      pending = parts.pop() ?? "";
      return parts.map((part) => part.replace(/\r$/, ""));
    },
    drain() {
      const rest = pending + decoder.end();
      pending = "";
      return rest;
    }
  };
}

type RecordBody = { line: string } | { tag?: string; msg: string; fields?: RuntimeLogFields };

/** Stamps, renders and redacts one record and writes it through the stream's own `write`. */
function recordWriter(target: {
  stream: RuntimeLogStream;
  original: RuntimeLogStream["write"];
  format: RuntimeLogFormat;
  now: () => Date;
  pid: number;
  role: string;
}): (body: RecordBody, cb?: WriteCallback) => boolean {
  const { stream, original, format, now, pid, role } = target;
  return (body, cb) => {
    const record = { ts: now().toISOString(), pid, role, ...body };
    // The one gate every stderr line passes: provider error bodies and thrown objects reach
    // it unfiltered, and the log file outlives the run.
    const text = `${redactSecretText(formatRuntimeLogLine(record, format))}\n`;
    return cb ? original.call(stream, text, cb) : original.call(stream, text);
  };
}

function passThrough(
  stream: RuntimeLogStream,
  original: RuntimeLogStream["write"],
  chunk: string | Uint8Array,
  encoding: BufferEncoding | undefined,
  cb: WriteCallback | undefined
): boolean {
  if (encoding) return original.call(stream, chunk, encoding, cb);
  return cb ? original.call(stream, chunk, cb) : original.call(stream, chunk);
}

/**
 * Stamps every complete line written to `stream` (default stderr). Idempotent:
 * a second call returns the first call's uninstall. Partial text is held until
 * its newline (flushed on process exit), and each line leaves as exactly one
 * underlying write, so lines from concurrent writers never interleave.
 * Never throws out of `write`.
 */
export function installRuntimeLogStamp(options: RuntimeLogStampOptions): () => void {
  if (active) return active.uninstall;
  const stream = options.stream ?? process.stderr;
  const format = options.format ?? resolveRuntimeLogFormat();
  const now = options.now ?? (() => new Date());
  const pid = options.pid ?? process.pid;
  const original = Reflect.get(stream, "write");
  const splitter = createLineSplitter();
  let enabled = true;
  let busy = false;

  const writeRecord = recordWriter({ stream, original, format, now, pid, role: options.role });
  const wrapped = (
    chunk: string | Uint8Array,
    encodingOrCb?: BufferEncoding | WriteCallback,
    maybeCb?: WriteCallback
  ): boolean => {
    const encoding = typeof encodingOrCb === "string" ? encodingOrCb : undefined;
    const cb = typeof encodingOrCb === "function" ? encodingOrCb : maybeCb;
    if (!enabled || busy) return passThrough(stream, original, chunk, encoding, cb);
    busy = true;
    try {
      const lines = splitter.push(chunk, encoding);
      let ok = true;
      lines.forEach((line, index) => {
        ok = writeRecord({ line }, index === lines.length - 1 ? cb : undefined) && ok;
      });
      if (lines.length === 0 && cb) process.nextTick(cb);
      return ok;
    } catch (error) {
      noteSuppressedError("runtime-log.write", error, "best-effort");
      try {
        return passThrough(stream, original, chunk, encoding, cb);
      } catch (inner) {
        noteSuppressedError("runtime-log.write-fallback", inner, "best-effort");
        return false;
      }
    } finally {
      busy = false;
    }
  };

  const flush = (): void => {
    try {
      const rest = splitter.drain();
      if (rest) writeRecord({ line: rest });
    } catch (error) {
      noteSuppressedError("runtime-log.flush", error, "best-effort");
    }
  };
  stream.write = wrapped;
  process.once("exit", flush);

  const uninstall = (): void => {
    if (!enabled) return;
    flush();
    enabled = false;
    process.off("exit", flush);
    if (stream.write === wrapped) stream.write = original;
    active = undefined;
  };
  active = {
    uninstall,
    emit: (event) => {
      try {
        writeRecord(event);
      } catch (error) {
        noteSuppressedError("runtime-log.emit", error, "best-effort");
      }
    }
  };
  return uninstall;
}

/**
 * A structured diagnostic event. With the stamp installed the record goes to it
 * as data (fields become JSON keys in JSONL); otherwise (CLI tools, tests) it
 * is the plain `[tag] message k=v` line on stderr. Never throws.
 */
export function logRuntimeEvent(tag: string, message: string, fields?: RuntimeLogFields): void {
  try {
    if (active) {
      active.emit({ tag, msg: message, ...(fields ? { fields } : {}) });
      return;
    }
    process.stderr.write(`${renderPlainEvent(tag, message, fields)}\n`);
  } catch (error) {
    noteSuppressedError("runtime-log.event", error, "best-effort");
  }
}
