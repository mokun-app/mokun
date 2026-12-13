import { describe, expect, it } from "vitest";

import { clipboardImageWriters, MAC_CLIPBOARD_ARGS } from "./clipboard-image-writers.js";

describe("clipboard image writers", () => {
  it("passes the output path to osascript as an argument, never inside the script", () => {
    const hostile = '/tmp/x" & (do shell script "touch /tmp/pwned") & "';
    const args = MAC_CLIPBOARD_ARGS(hostile);
    expect(args.at(-1)).toBe(hostile);
    const scriptLines = args.filter((_, index) => args[index - 1] === "-e");
    expect(scriptLines.join("\n")).not.toContain("pwned");
    expect(scriptLines[0]).toBe("on run argv");
  });

  it("offers one writer on macOS and Windows, two on Linux, none elsewhere", () => {
    expect(clipboardImageWriters("darwin")).toHaveLength(1);
    expect(clipboardImageWriters("win32")).toHaveLength(1);
    expect(clipboardImageWriters("linux")).toHaveLength(2);
    expect(clipboardImageWriters("freebsd")).toHaveLength(0);
  });
});
