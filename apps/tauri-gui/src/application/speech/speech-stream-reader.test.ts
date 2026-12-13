import { describe, expect, it, vi } from "vitest";
import type {
  SpeechStreamHandle,
  SpeechStreamResult,
  SpeechTransport
} from "../../domain/speech-transport.js";
import { readSpeechStream } from "./speech-stream-reader.js";
import type { SpeechFrame } from "./speech-frames.js";

function frameBytes(header: Record<string, unknown>): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(8 + json.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, json.length, true);
  out.set(json, 4);
  view.setUint32(4 + json.length, 0, true);
  return out;
}

interface Script {
  /** What one connection does: deliver bytes, then settle with `result`. */
  chunks?: Uint8Array[];
  result: SpeechStreamResult;
}

function transportOf(scripts: Script[]) {
  const opened: string[] = [];
  const cancels = vi.fn();
  const transport: SpeechTransport = {
    available: true,
    openStream(_connection, streamId, onBytes): SpeechStreamHandle {
      opened.push(streamId);
      const script = scripts.shift() ?? { result: { outcome: "ended" } };
      return {
        finished: Promise.resolve().then(() => {
          for (const chunk of script.chunks ?? []) onBytes(chunk);
          return script.result;
        }),
        cancel: cancels
      };
    },
    postAudio: async () => ({ accepted: true }),
    dictate: async () => ({ ok: true, text: "" }),
    listMicrophones: async () => null,
    openMicrophone: async () => null
  };
  return { transport, opened, cancels };
}

const noWait = async () => {};

describe("readSpeechStream", () => {
  it("decodes frames across byte slices and ends with the runtime's end frame", async () => {
    const bytes = new Uint8Array([
      ...frameBytes({ kind: "interrupt", seq: 0, reason: "barge_in" }),
      ...frameBytes({ kind: "end", seq: 1, reason: "stopped" })
    ]);
    const { transport } = transportOf([
      { chunks: [bytes.slice(0, 5), bytes.slice(5)], result: { outcome: "ended" } }
    ]);
    const frames: SpeechFrame[] = [];
    const reader = readSpeechStream({
      transport,
      connectionId: "c",
      streamId: "s",
      reconnect: true,
      onFrame: (frame) => frames.push(frame),
      sleep: noWait
    });
    expect(await reader.finished).toEqual({ kind: "end", reason: "stopped" });
    expect(frames.map((frame) => frame.kind)).toEqual(["interrupt", "end"]);
  });

  it("calls a body that ended without an end frame drained for read-aloud", async () => {
    const { transport } = transportOf([{ result: { outcome: "ended" } }]);
    const reader = readSpeechStream({
      transport,
      connectionId: "c",
      streamId: "s",
      reconnect: false,
      onFrame: () => {},
      sleep: noWait
    });
    expect(await reader.finished).toEqual({ kind: "drained" });
  });

  it("reads a talk stream again after a drop and carries on", async () => {
    const { transport, opened } = transportOf([
      { result: { outcome: "failed", failure: { kind: "network", message: "reset" } } },
      { result: { outcome: "failed", failure: { kind: "status", status: 409, message: "busy" } } },
      {
        chunks: [frameBytes({ kind: "end", seq: 5, reason: "done" })],
        result: { outcome: "ended" }
      }
    ]);
    const sleeps: number[] = [];
    const reader = readSpeechStream({
      transport,
      connectionId: "c",
      streamId: "s",
      reconnect: true,
      onFrame: () => {},
      sleep: async (ms) => void sleeps.push(ms)
    });
    expect(await reader.finished).toEqual({ kind: "end", reason: "done" });
    expect(opened).toEqual(["s", "s", "s"]);
    expect(sleeps).toEqual([400, 800]);
  });

  it("gives a talk stream up when the grace window is spent", async () => {
    const down: Script = {
      result: { outcome: "failed", failure: { kind: "network", message: "x" } }
    };
    const { transport, opened } = transportOf(Array.from({ length: 20 }, () => ({ ...down })));
    let clock = 0;
    const reader = readSpeechStream({
      transport,
      connectionId: "c",
      streamId: "s",
      reconnect: true,
      onFrame: () => {},
      sleep: async (ms) => void (clock += ms),
      now: () => clock
    });
    expect(await reader.finished).toEqual({ kind: "lost" });
    // 0.4 + 0.8 + 1.6 + 3.2 + 6.4 s = 12.4 s, the next pause would pass 16 s.
    expect(opened).toHaveLength(6);
  });

  it("does not retry a stream the runtime does not know", async () => {
    const { transport, opened } = transportOf([
      { result: { outcome: "failed", failure: { kind: "status", status: 404, message: "no" } } }
    ]);
    const reader = readSpeechStream({
      transport,
      connectionId: "c",
      streamId: "s",
      reconnect: true,
      onFrame: () => {},
      sleep: noWait
    });
    expect(await reader.finished).toEqual({ kind: "lost" });
    expect(opened).toHaveLength(1);
  });

  it("does not retry a read-aloud stream that broke", async () => {
    const { transport, opened } = transportOf([
      { result: { outcome: "failed", failure: { kind: "network", message: "x" } } }
    ]);
    const reader = readSpeechStream({
      transport,
      connectionId: "c",
      streamId: "s",
      reconnect: false,
      onFrame: () => {},
      sleep: noWait
    });
    expect(await reader.finished).toEqual({ kind: "lost" });
    expect(opened).toHaveLength(1);
  });

  it("treats a body that is not a speech stream as lost", async () => {
    const garbage = new Uint8Array(8).fill(0xff);
    const { transport, cancels } = transportOf([
      { chunks: [garbage], result: { outcome: "ended" } }
    ]);
    const reader = readSpeechStream({
      transport,
      connectionId: "c",
      streamId: "s",
      reconnect: true,
      onFrame: () => {},
      sleep: noWait
    });
    expect(await reader.finished).toEqual({ kind: "lost" });
    expect(cancels).toHaveBeenCalled();
  });

  it("stops reading when cancelled", async () => {
    const { transport, cancels } = transportOf([{ result: { outcome: "ended" } }]);
    const reader = readSpeechStream({
      transport,
      connectionId: "c",
      streamId: "s",
      reconnect: true,
      onFrame: () => {},
      sleep: noWait
    });
    reader.cancel();
    expect(await reader.finished).toEqual({ kind: "cancelled" });
    expect(cancels).toHaveBeenCalled();
  });
});
