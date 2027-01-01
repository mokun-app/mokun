import { describe, expect, it } from "vitest";

import { parseExecArgs, splitRuleList } from "./headless-exec-args.js";

describe("mokun exec arguments", () => {
  it("reads the prompt, format, session and permission flags", () => {
    const parsed = parseExecArgs([
      "--output-format",
      "stream-json",
      "--permission-mode",
      "full-auto",
      "--allowed-tools",
      "Bash(npm test:*),Read",
      "--disallowed-tools",
      "Bash(git push:*)",
      "--resume",
      "abc",
      "fix",
      "the",
      "build"
    ]);
    expect(parsed).toMatchObject({
      prompt: "fix the build",
      outputFormat: "stream-json",
      permissionMode: "full-auto",
      allowedTools: ["Bash(npm test:*)", "Read"],
      disallowedTools: ["Bash(git push:*)"],
      resume: "abc",
      continueLast: false,
      dangerouslySkipSandbox: false
    });
  });

  it("takes the camel-case spelling of the tool rules", () => {
    const parsed = parseExecArgs(["--allowedTools", "Read", "--disallowedTools", "Bash", "look"]);
    expect(parsed).toMatchObject({ allowedTools: ["Read"], disallowedTools: ["Bash"] });
  });

  it("refuses what it cannot run", () => {
    expect(parseExecArgs(["--output-format", "xml", "x"])).toMatchObject({
      error: expect.stringContaining("output-format")
    });
    expect(parseExecArgs(["--permission-mode", "yolo", "x"])).toMatchObject({
      error: expect.stringContaining("permission-mode")
    });
    expect(parseExecArgs(["--resume", "a", "--continue", "x"])).toMatchObject({
      error: expect.stringContaining("not both")
    });
    expect(parseExecArgs(["--frobnicate", "x"])).toEqual({ error: "unknown option --frobnicate" });
  });

  it("takes a quoted sentence that begins with an option for the task", () => {
    const task = "--sort=size puts equal tides in the wrong order, please fix it";
    expect(parseExecArgs(["-m", "tide-1", task])).toMatchObject({ prompt: task });
    expect(parseExecArgs(["--", "--sort", "is broken"])).toMatchObject({
      prompt: "--sort is broken"
    });
    expect(parseExecArgs(["--allowed-tool=Bash(npm test:*) Read", "fix it"])).toEqual({
      error: "unknown option --allowed-tool"
    });
  });

  it("keeps commas and spaces inside a rule's parentheses", () => {
    expect(splitRuleList("Bash(npm run test, lint:*) Read,  Edit(src/**)")).toEqual([
      "Bash(npm run test, lint:*)",
      "Read",
      "Edit(src/**)"
    ]);
  });
});

describe("mokun exec options shared with the terminal client", () => {
  it("takes -m and --model for this run, and --mode for --permission-mode", () => {
    expect(parseExecArgs(["-m", "tide/large", "count", "boats"])).toMatchObject({
      model: "tide/large",
      prompt: "count boats"
    });
    expect(parseExecArgs(["--model=tide-small", "--mode", "plan", "x"])).toMatchObject({
      model: "tide-small",
      permissionMode: "plan"
    });
    expect(parseExecArgs(["x"])).not.toHaveProperty("model");
  });

  it("reads -p before another option as the mark of a run without a screen", () => {
    expect(parseExecArgs(["-p", "-m", "tide-small", "count boats"])).toMatchObject({
      model: "tide-small",
      prompt: "count boats"
    });
    expect(parseExecArgs(["-p", "- list the boats"])).toMatchObject({ prompt: "- list the boats" });
    expect(parseExecArgs(["--prompt", "--help"])).toMatchObject({ prompt: "--help" });
  });

  it("keeps every word of a task typed without quotes", () => {
    expect(parseExecArgs(["-p", "count", "the", "boats"])).toMatchObject({
      prompt: "count the boats"
    });
  });

  it("leaves the task open when only the mark is given, for a run that is fed on stdin", () => {
    expect(parseExecArgs(["-p"])).toMatchObject({ prompt: "" });
    expect(parseExecArgs(["-m", "tide-small", "-p"])).toMatchObject({ prompt: "" });
  });

  it("answers -h and --help wherever they stand", () => {
    for (const args of [["--help"], ["-h"], ["-p", "--help"], ["--model", "a", "-h"]]) {
      expect(parseExecArgs(args)).toEqual({ help: true });
    }
  });

  it("keeps the log lines quiet unless --verbose asks for them", () => {
    expect(parseExecArgs(["x"])).toMatchObject({ verbose: false });
    expect(parseExecArgs(["--verbose", "x"])).toMatchObject({ verbose: true });
  });
});
