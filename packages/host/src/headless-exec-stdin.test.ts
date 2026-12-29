import { PassThrough } from "node:stream";

import { describe, expect, it } from "vitest";

import { promptWithInput, readPipedInput } from "./headless-exec-stdin.js";

const QUIET = 20;

function read(source: "none" | "ends" | "may-stay-open") {
  const stream = new PassThrough();
  const said: string[] = [];
  const result = readPipedInput({
    source,
    stream,
    say: (line) => said.push(line),
    quietMs: QUIET
  });
  return { stream, said, result };
}
const quietTime = () => new Promise((resolve) => setTimeout(resolve, QUIET * 3));

describe("text piped into mokun exec", () => {
  it("reads a pipe to its end, however long it stays quiet, and says that it waits", async () => {
    const { stream, said, result } = read("ends");
    await quietTime();
    expect(said).toHaveLength(1);
    stream.write("three boats\n");
    await quietTime();
    stream.end("two berths\n");
    expect(await result).toBe("three boats\ntwo berths\n");
  });

  it("does not wait for a caller that never closes the socket it opened", async () => {
    const { said, result } = read("may-stay-open");
    expect(await result).toBe("");
    expect(said).toEqual([]);
  });

  it("reads such a socket to its end once something came", async () => {
    const { stream, result } = read("may-stay-open");
    stream.write("three ");
    await quietTime();
    stream.end("boats");
    expect(await result).toBe("three boats");
  });

  it("refuses what is too long instead of cutting it", async () => {
    const { stream, result } = read("ends");
    stream.write("x".repeat(1_000_001));
    expect(await result).toEqual({ error: expect.stringContaining("over 1 MB") });
  });

  it("does not touch a terminal", async () => {
    expect(await read("none").result).toBe("");
  });

  it("puts the text behind the task, or takes it as the task", () => {
    expect(promptWithInput("count them", "three boats\n")).toBe(
      "count them\n\n<stdin>\nthree boats\n</stdin>"
    );
    expect(promptWithInput("", "count the boats\n")).toBe("count the boats");
    expect(promptWithInput("count them", " \n")).toBe("count them");
  });
});
