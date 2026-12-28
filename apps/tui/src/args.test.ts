import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { parseArgs } from "./args.js";

const root = makeTempDirSync("tui-args-");
mkdirSync(path.join(root, "shop"));
writeFileSync(path.join(root, "notes.txt"), "");

describe("parseArgs", () => {
  it("opens the current folder when nothing is named", () => {
    expect(parseArgs([], root)).toEqual({
      kind: "open",
      options: { folder: root, continueLast: false }
    });
  });

  it("reads the folder and every option, in any order", () => {
    const args = [
      "-m",
      "acme-1",
      path.join(root, "shop"),
      "--mode=plan",
      "--prompt",
      "fix it",
      "-c"
    ];
    expect(parseArgs(args)).toEqual({
      kind: "open",
      options: {
        folder: path.join(root, "shop"),
        continueLast: true,
        model: "acme-1",
        mode: "plan",
        prompt: "fix it"
      }
    });
  });

  it.each([
    [[path.join(root, "gone")], "There is no folder"],
    [[path.join(root, "notes.txt")], "is a file"],
    [["--resume"], "needs a value"],
    [["--fast"], "Unknown option --fast"],
    [["-c", "-r", "a1"], "not both"],
    [["--mode", "yolo"], "--mode is one of"],
    [["fix", "it"], "One folder at a time"]
  ])("says what is wrong with %j", (args, message) => {
    expect(parseArgs(args, root)).toMatchObject({
      kind: "error",
      message: expect.stringContaining(message) as string
    });
  });

  it("prefers help to everything else", () => {
    expect(parseArgs(["--help"], root)).toEqual({ kind: "help" });
  });
});
