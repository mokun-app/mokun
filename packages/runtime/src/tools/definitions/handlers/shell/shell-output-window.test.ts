import { describe, expect, it } from "vitest";

import {
  appendBoundedShellOutput,
  boundShellOutputText,
  readShellOutputWindow,
  replaceBoundedShellOutput,
  shellOutputTotalChars,
  SHELL_OUTPUT_HEAD_CHARS,
  SHELL_OUTPUT_TAIL_CHARS,
  type BoundedShellOutput
} from "./shell-output-window.js";

describe("shell output window", () => {
  it("keeps everything below the window", () => {
    const task: BoundedShellOutput = { output: "", outputTruncated: false };
    appendBoundedShellOutput(task, "a".repeat(1000));
    expect(task.output).toHaveLength(1000);
    expect(task.outputTruncated).toBe(false);
  });

  it("keeps head and the latest tail across many chunks", () => {
    const task: BoundedShellOutput = { output: "", outputTruncated: false };
    appendBoundedShellOutput(task, "HEAD-START ");
    for (let i = 0; i < 40; i++) appendBoundedShellOutput(task, "x".repeat(10_000));
    appendBoundedShellOutput(task, " 12 tests failed");
    expect(task.outputTruncated).toBe(true);
    expect(task.output.startsWith("HEAD-START ")).toBe(true);
    expect(task.output.endsWith(" 12 tests failed")).toBe(true);
    expect(task.output).toContain("characters omitted");
    expect(task.output.length).toBeLessThan(
      SHELL_OUTPUT_HEAD_CHARS + SHELL_OUTPUT_TAIL_CHARS + 200
    );
    const total = 11 + 400_000 + 16;
    expect(task.outputOmittedChars).toBe(total - SHELL_OUTPUT_HEAD_CHARS - SHELL_OUTPUT_TAIL_CHARS);
  });

  it("bounds a whole file the same way", () => {
    const text = `start${"y".repeat(300_000)}end-verdict`;
    const bounded = boundShellOutputText(text);
    expect(bounded.truncated).toBe(true);
    expect(bounded.output.startsWith("start")).toBe(true);
    expect(bounded.output.endsWith("end-verdict")).toBe(true);
  });
});

describe("absolute offsets over the rolling head+tail window", () => {
  function emit(task: BoundedShellOutput, chars: number, char = "x"): void {
    for (let done = 0; done < chars; done += 10_000) {
      appendBoundedShellOutput(task, char.repeat(Math.min(10_000, chars - done)));
    }
  }

  it("counts every emitted character monotonically", () => {
    const task: BoundedShellOutput = { output: "", outputTruncated: false };
    emit(task, 500_000);
    expect(shellOutputTotalChars(task)).toBe(500_000);
    emit(task, 1_000);
    expect(shellOutputTotalChars(task)).toBe(501_000);
  });

  it("pages the head exactly, then names the gap and jumps to the tail start", () => {
    const task: BoundedShellOutput = { output: "", outputTruncated: false };
    appendBoundedShellOutput(task, "0123456789");
    emit(task, 400_000);
    appendBoundedShellOutput(task, "VERDICT");
    const total = shellOutputTotalChars(task);
    const first = readShellOutputWindow(task, 0, 4);
    expect(first.text).toBe("0123");
    expect(first.nextOffset).toBe(4);

    const atHeadEnd = readShellOutputWindow(task, SHELL_OUTPUT_HEAD_CHARS - 2, 10);
    expect(atHeadEnd.omitted).toEqual({
      from: SHELL_OUTPUT_HEAD_CHARS,
      to: total - SHELL_OUTPUT_TAIL_CHARS
    });
    expect(atHeadEnd.text).toContain(
      `output continues at offset ${(total - SHELL_OUTPUT_TAIL_CHARS).toLocaleString("en-US")}`
    );
    expect(atHeadEnd.nextOffset).toBe(total - SHELL_OUTPUT_TAIL_CHARS + 8);

    const inGap = readShellOutputWindow(task, 200_000, 100);
    expect(inGap.omitted?.from).toBe(200_000);
    expect(inGap.tailStartsAt).toBe(total - SHELL_OUTPUT_TAIL_CHARS);

    const end = readShellOutputWindow(task, total - 7, 100);
    expect(end.text).toBe("VERDICT");
    expect(end.nextOffset).toBe(total);
  });

  it("keeps a reader's position stable while the tail rolls on", () => {
    const task: BoundedShellOutput = { output: "", outputTruncated: false };
    emit(task, 300_000);
    const read = readShellOutputWindow(task, shellOutputTotalChars(task) - 100, 100);
    expect(read.nextOffset).toBe(300_000);
    appendBoundedShellOutput(task, "NEW-LINE");
    const next = readShellOutputWindow(task, read.nextOffset, 100);
    // No skip, no repeat: exactly the characters emitted since.
    expect(next.text).toBe("NEW-LINE");
    expect(next.nextOffset).toBe(300_008);
  });

  it("re-bounds a file-backed text with the same absolute positions", () => {
    const task: BoundedShellOutput = { output: "", outputTruncated: false };
    replaceBoundedShellOutput(task, `start${"y".repeat(300_000)}end`);
    expect(shellOutputTotalChars(task)).toBe(300_008);
    expect(readShellOutputWindow(task, 300_005).text).toBe("end");
    replaceBoundedShellOutput(task, "short");
    expect(task.outputHead).toBeUndefined();
    expect(readShellOutputWindow(task, 0).text).toBe("short");
  });
});
