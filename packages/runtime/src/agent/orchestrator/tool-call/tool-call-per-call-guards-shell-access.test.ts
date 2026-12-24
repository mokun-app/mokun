import { describe, expect, it } from "vitest";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { SHELL_FILE_ACCESS_NOTE } from "../../../tools/shell/shell-file-access.js";
import { steerOnShellFileAccess } from "./tool-call-per-call-guards-shell-access.js";
import { RunNoteLatches } from "../loop-turn/loop-turn-notes.js";
import type { GuardExecutionState } from "./tool-call-pre-guards-types.js";

const WORKSPACE = "/tmp/mokun-fixture-workspace";

function call(id: string, args: Record<string, unknown>): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name: "shell_exec", arguments: JSON.stringify(args) }
  };
}

function harness() {
  const notes: Array<[string, string]> = [];
  const state = {
    options: {
      workspaceRoot: WORKSPACE,
      loopCtx: { notes: new RunNoteLatches() },
      sink: { addSteerNote: (id: string, note: string) => notes.push([id, note]) }
    }
  } as unknown as GuardExecutionState;
  const steer = (tc: ProviderToolCall) =>
    steerOnShellFileAccess(
      state,
      tc,
      (JSON.parse(tc.function.arguments) as { command: string }).command
    );
  return { notes, steer };
}

describe("steerOnShellFileAccess", () => {
  it("notes the workspace-tool preference once per run, never again", () => {
    const { notes, steer } = harness();
    steer(call("a", { command: "cat src/app.ts" }));
    steer(call("b", { command: "rg 'useState' src" }));
    expect(notes).toEqual([["a", SHELL_FILE_ACCESS_NOTE]]);
  });

  it("stays quiet for commands that are not workspace file access", () => {
    const { notes, steer } = harness();
    steer(call("a", { command: "npm test" }));
    steer(call("b", { command: "cat /etc/hosts" }));
    expect(notes).toEqual([]);
  });

  it("stays quiet for an escalated call", () => {
    const { notes, steer } = harness();
    steer(call("a", { command: "cat src/app.ts", escalate: true }));
    expect(notes).toEqual([]);
  });
});
