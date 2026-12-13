/**
 * Stream-recording tap: record REAL provider chunk sequences — exact chunk
 * boundaries, finish_reason placement, tool-call fragmentation — as JSONL
 * fixtures that `ScriptedGateway` can later replay. Recording is a
 * manual dev action (`MOKUN_RECORD_STREAM=1`), never a runtime feature.
 */

import path from "node:path";
import {
  appendHarnessOwnedFileSync,
  openHarnessOwnedDirSync
} from "../../tools/workspace-write/harness-fs.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

export type StreamRecordingLine =
  | { kind: "turn_start"; turn: number; model?: string; recordedAt: string }
  | { kind: "chunk"; turn: number; seq: number; chunk: unknown }
  | { kind: "turn_end"; turn: number; error?: string };

interface RecordableGateway {
  streamChatCompletion(...args: never[]): AsyncGenerator<unknown>;
}

export function defaultStreamRecordingPath(workspaceRoot: string): string {
  return path.join(
    workspaceRoot,
    ".mokun",
    "stream-recordings",
    `${new Date().toISOString().replace(/[:.]/g, "-")}.jsonl`
  );
}

/**
 * Wrap a gateway so every streamed chunk is appended to a JSONL fixture.
 * Implemented as a Proxy binding every other member to the original instance
 * (class gateways keep their private state); the stream itself is pass-through:
 * chunks yielded unchanged, errors re-thrown after being recorded.
 */
export function wrapGatewayWithStreamRecording<T extends RecordableGateway>(
  gateway: T,
  filePath: string,
  workspaceRoot: string
): T {
  let turn = 0;
  let dirReady = false;

  const writeLine = (line: StreamRecordingLine): void => {
    try {
      if (!dirReady) {
        openHarnessOwnedDirSync(
          workspaceRoot,
          path.relative(workspaceRoot, path.dirname(filePath))
        );
        dirReady = true;
      }
      appendHarnessOwnedFileSync(filePath, `${JSON.stringify(line)}\n`);
    } catch (error) {
      // Recording must never break the run it observes.
      noteSuppressedError("stream-recording-tap.writeLine", error);
    }
  };

  async function* recordingStream(
    this: unknown,
    ...args: Parameters<T["streamChatCompletion"]>
  ): AsyncGenerator<unknown> {
    const thisTurn = ++turn;
    const request = args[0] as { model?: unknown } | undefined;
    const model =
      request && typeof request === "object" && typeof request.model === "string"
        ? request.model
        : undefined;
    writeLine({
      kind: "turn_start",
      turn: thisTurn,
      ...(model ? { model } : {}),
      recordedAt: new Date().toISOString()
    });
    let seq = 0;
    try {
      for await (const chunk of gateway.streamChatCompletion(...args)) {
        writeLine({ kind: "chunk", turn: thisTurn, seq: ++seq, chunk });
        yield chunk;
      }
      writeLine({ kind: "turn_end", turn: thisTurn });
    } catch (error) {
      writeLine({
        kind: "turn_end",
        turn: thisTurn,
        error: unknownErrorMessage(error)
      });
      throw error;
    }
  }

  return new Proxy(gateway, {
    get(target, prop, receiver) {
      if (prop === "streamChatCompletion") return recordingStream;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function"
        ? (value as (...a: unknown[]) => unknown).bind(target)
        : value;
    }
  });
}
