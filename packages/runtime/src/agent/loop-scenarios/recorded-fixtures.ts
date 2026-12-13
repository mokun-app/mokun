import { readFile } from "node:fs/promises";

import type { ChatCompletionChunk } from "../../provider/openai-compatible-gateway.js";
import type { ScriptedTurn } from "./scripted-gateway.js";
import type { StreamRecordingLine } from "./stream-recording-tap.js";

export interface RecordedFixtureTurn {
  turn: number;
  model?: string;
  chunks: ChatCompletionChunk[];
}

export async function loadRecordedFixture(path: string): Promise<RecordedFixtureTurn[]> {
  const raw = await readFile(path, "utf8");
  const lines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as StreamRecordingLine);

  const turns: RecordedFixtureTurn[] = [];
  let current: RecordedFixtureTurn | null = null;

  for (const line of lines) {
    if (line.kind === "turn_start") {
      if (current) {
        throw new Error(
          `Recorded fixture ${path} started turn ${line.turn} before ending turn ${current.turn}.`
        );
      }
      current = { turn: line.turn, ...(line.model ? { model: line.model } : {}), chunks: [] };
      continue;
    }
    if (line.kind === "chunk") {
      if (!current || current.turn !== line.turn) {
        throw new Error(`Recorded fixture ${path} emitted chunk outside active turn ${line.turn}.`);
      }
      current.chunks.push(line.chunk as ChatCompletionChunk);
      continue;
    }
    if (!current || current.turn !== line.turn) {
      throw new Error(`Recorded fixture ${path} ended turn ${line.turn} without a matching start.`);
    }
    if (current.chunks.length === 0) {
      throw new Error(`Recorded fixture ${path} ended turn ${line.turn} without any chunks.`);
    }
    turns.push(current);
    current = null;
  }

  if (current) {
    throw new Error(`Recorded fixture ${path} ended with unterminated turn ${current.turn}.`);
  }
  if (turns.length === 0) {
    throw new Error(`Recorded fixture ${path} contained no turns.`);
  }

  return turns;
}

export function fixtureTurnsToScript(turns: readonly RecordedFixtureTurn[]): ScriptedTurn[] {
  return turns.map((turn) => ({ chunks: turn.chunks }));
}
