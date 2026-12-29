// Text piped into `mokun exec`: `git diff | mokun -p "review this"`.

import { fstatSync } from "node:fs";

import { noteSuppressedError } from "@mokun/runtime";

/** Bytes taken from stdin; more fills a model's window before the task starts. @provenance cap */
const INPUT_LIMIT_BYTES = 1_000_000;
/** Quiet time on stdin before the caller is told. @provenance design */
const QUIET_MS = 3_000;

/**
 * What stdin is. A shell's pipe or a file has an end, so it is read to it. A socket is what a
 * program gives a child it starts, and many never close it: one that stays quiet is no input.
 */
export type InputSource = "none" | "ends" | "may-stay-open";

export function inputSource(fd = 0): InputSource {
  try {
    const stat = fstatSync(fd);
    if (stat.isFIFO() || stat.isFile()) return "ends";
    return stat.isSocket() ? "may-stay-open" : "none";
  } catch (error) {
    noteSuppressedError("headless-exec-stdin.input-source", error, "probe");
    return "none";
  }
}

export interface PipedInputOptions {
  source: InputSource;
  stream?: NodeJS.ReadableStream;
  say?: (line: string) => void;
  /** Test seam. */
  quietMs?: number;
}

/** Everything piped in, or what is wrong with it; empty when nothing was. */
export async function readPipedInput({
  source,
  stream = process.stdin,
  say = (line) => console.error(line),
  quietMs = QUIET_MS
}: PipedInputOptions): Promise<string | { error: string }> {
  if (source === "none") return "";
  const chunks: Buffer[] = [];
  let size = 0;
  return new Promise((resolve, reject) => {
    const finish = (result: string | { error: string }) => {
      clearTimeout(quiet);
      stream.removeAllListeners("data");
      stream.pause();
      resolve(result);
    };
    const quiet = setTimeout(() => {
      if (source === "may-stay-open") return finish("");
      say("[mokun exec] waiting for the piped input to end (add </dev/null to run without it)");
    }, quietMs);
    stream.on("data", (chunk: Buffer | string) => {
      clearTimeout(quiet);
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      chunks.push(bytes);
      if (size > INPUT_LIMIT_BYTES) {
        finish({ error: "the piped input is over 1 MB; save it to a file and name that file" });
      }
    });
    stream.once("end", () => finish(Buffer.concat(chunks).toString("utf8")));
    stream.once("error", reject);
  });
}

/** The task with the piped text behind it, marked so that the model tells the two apart. */
export function promptWithInput(prompt: string, piped: string): string {
  const input = piped.trim();
  if (!input || !prompt) return prompt || input;
  return `${prompt}\n\n<stdin>\n${input}\n</stdin>`;
}
