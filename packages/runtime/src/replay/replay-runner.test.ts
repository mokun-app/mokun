import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { hashReplayValue } from "../agent/trace/trace-recorder.js";
import { runToolArgsReplay } from "./replay-runner.js";
import type { IncidentFixtureV1 } from "../agent/trace/types.js";
import { makeTempDir } from "@mokun/core/test-support";

function eventBase(sequence: number) {
  return { sequence, recordedAt: "<TIME>" };
}

describe("runToolArgsReplay", () => {
  it("runs local reads in scratch and never mutates the source fixture", async () => {
    const source = await makeTempDir("replay-source-");
    const sourceFile = path.join(source, "original.txt");
    await writeFile(sourceFile, "unchanged", "utf8");
    const fixture: IncidentFixtureV1 = {
      version: 1,
      id: "read",
      incidentClass: "workspace-read",
      description: "read is deterministic",
      coverage: "live_tool_args",
      setupFiles: [{ path: "hello.txt", content: "hello" }],
      events: [
        {
          type: "tool_call",
          ...eventBase(1),
          callId: "1",
          toolName: "workspace_read",
          rawArguments: '{"path":"hello.txt"}',
          mode: "fixture_local"
        },
        {
          type: "tool_result",
          ...eventBase(2),
          callId: "1",
          toolName: "workspace_read",
          output: "hello",
          outputHash: hashReplayValue("hello")
        }
      ],
      expected: { outcome: "matched" }
    };
    const report = await runToolArgsReplay(fixture);
    expect(report.matched).toBe(true);
    expect(report.calls[0]?.status).toBe("matched");
    expect(await readFile(sourceFile, "utf8")).toBe("unchanged");
  });

  it("substitutes captured results and applies their workspace delta for later reads", async () => {
    const output = "created";
    const fixture: IncidentFixtureV1 = {
      version: 1,
      id: "captured-delta",
      incidentClass: "shell-delta",
      description: "captured shell is never executed",
      coverage: "live_tool_args",
      setupFiles: [],
      events: [
        {
          type: "tool_call",
          ...eventBase(1),
          callId: "shell",
          toolName: "shell_exec",
          rawArguments: '{"command":"forbidden"}',
          mode: "captured"
        },
        {
          type: "tool_result",
          ...eventBase(2),
          callId: "shell",
          toolName: "shell_exec",
          output: "ok",
          outputHash: hashReplayValue("ok"),
          workspaceDelta: [{ operation: "write", path: "result.txt", content: output }]
        },
        {
          type: "tool_call",
          ...eventBase(3),
          callId: "read",
          toolName: "workspace_read",
          rawArguments: '{"path":"result.txt"}',
          mode: "fixture_local"
        },
        {
          type: "tool_result",
          ...eventBase(4),
          callId: "read",
          toolName: "workspace_read",
          output,
          outputHash: hashReplayValue(output)
        }
      ],
      expected: { outcome: "matched" }
    };
    const report = await runToolArgsReplay(fixture);
    expect(report.calls.map((call) => call.status)).toEqual(["captured", "matched"]);
  });

  it("rejects traversal before materializing a fixture", async () => {
    const fixture = {
      version: 1,
      id: "bad",
      incidentClass: "security",
      description: "bad path",
      coverage: "captured_only",
      setupFiles: [{ path: "../escape", content: "x" }],
      events: [],
      expected: { outcome: "rejected" }
    };
    await expect(runToolArgsReplay(fixture)).rejects.toThrow("Unsafe fixture path");
  });
});
