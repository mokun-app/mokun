import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { classifyUserActClass } from "./task-harness/task-harness-act-class.js";
import { prepareBehavioralBugRecovery } from "./behavioral-bug-policy.js";
import { resolveModelRuntimeProfile } from "../models/model-runtime-profile.js";
import { makeTempDir } from "@mokun/core/test-support";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop();
    if (directory) await rm(directory, { recursive: true, force: true });
  }
});

describe("code-mode harness integrity", () => {
  it("feature requests are not bug reports", () => {
    for (const message of [
      "make the animation play",
      "make the page render faster",
      "get the dashboard to show the chart",
      "make the CLI run on Windows",
      "make the upload work"
    ]) {
      expect(classifyUserActClass(message, "existing"), message).toBe("bounded_act");
    }
    // Prose defects are the overlay's (task-harness-semantic.phase4 replays it);
    // the structural owner reads pasted failure output only.
    expect(
      classifyUserActClass(
        "submit crashes:\nTypeError: x is undefined\n    at submit (src/a.ts:3:1)",
        "existing"
      )
    ).toBe("bug_report");
  });

  it("non-HTML workspace gets no browser-verify prompt", async () => {
    const root = await makeTempDir("mokun-phase0-python-");
    temporaryDirectories.push(root);
    await writeFile(path.join(root, "main.py"), "print('hello')\n", "utf8");
    const prepared = await prepareBehavioralBugRecovery({
      workspaceRoot: root,
      userMessage: "the Python script crashes on startup",
      taskHarness: { actClass: "bug_report", occupancy: "existing" }
    });
    expect(prepared?.prompt).not.toContain("workspace_browser_verify");
  });

  it("unknown model ids default to 65_536 until discovery", () => {
    expect(resolveModelRuntimeProfile("mystery-model").maxContextTokens).toBe(65_536);
  });
});
