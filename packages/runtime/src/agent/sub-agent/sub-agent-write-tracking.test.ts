import { describe, expect, it } from "vitest";

import type {
  ProviderMessage,
  ProviderToolCall
} from "../../provider/openai-compatible-gateway.js";
import {
  allToolResultsFailed,
  collectSuccessfulWrites,
  markProgramResult
} from "./sub-agent-write-tracking.js";

function call(id: string, name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function result(id: string, content: Record<string, unknown>): ProviderMessage {
  return { role: "tool", tool_call_id: id, content: JSON.stringify(content) };
}

describe("sub-agent write tracking — writes that changed nothing", () => {
  it("records real writes and skips no-ops from any tool (0-line replace, `unchanged` deliverable)", () => {
    const modified = new Map<string, string>();
    const fingerprints = new Map<string, Set<string>>();
    const writes = collectSuccessfulWrites(
      [
        call("1", "create_spreadsheet", { path: "documents/a.xlsx", sheets: [] }),
        call("2", "create_spreadsheet", { path: "documents/b.xlsx", sheets: [] }),
        call("3", "workspace_replace", { path: "src/c.ts", old_string: "x", new_string: "x" })
      ],
      [
        result("1", { success: true, writtenPaths: ["artifacts/documents/a.xlsx"] }),
        result("2", {
          success: true,
          writtenPaths: ["artifacts/documents/b.xlsx"],
          unchanged: true
        }),
        result("3", { success: true, path: "src/c.ts", additions: 0, deletions: 0 })
      ],
      modified,
      fingerprints
    );

    expect(writes).toEqual([{ path: "artifacts/documents/a.xlsx", tool: "create_spreadsheet" }]);
    expect([...modified.keys()]).toEqual(["artifacts/documents/a.xlsx"]);
  });
});

describe("sub-agent write tracking — failure is read from the result envelope", () => {
  it("does not treat a successful read that quotes failure text as a failed call", () => {
    const logRead: ProviderMessage = {
      role: "tool",
      tool_call_id: "r1",
      content: "test/report.log\n  ✗ parses dates — failed: expected 3, got 4\n[tool output]"
    };
    expect(allToolResultsFailed([logRead])).toBe(false);
  });

  it("still treats error envelopes, policy blocks and Failed: chrome as failures", () => {
    const failures: ProviderMessage[] = [
      { role: "tool", tool_call_id: "a", content: "<error>Tool workspace_read failed</error>" },
      { role: "tool", tool_call_id: "b", content: "[BLOCKED: path outside the workspace]" },
      { role: "tool", tool_call_id: "c", content: "Failed: old_string not found" },
      { role: "tool", tool_call_id: "d", content: JSON.stringify({ success: false }) }
    ];
    expect(allToolResultsFailed(failures)).toBe(true);
  });

  it("does not count a program that ran and exited non-zero as a failed call", () => {
    const ran = markProgramResult({
      role: "tool",
      tool_call_id: "p",
      content: "Error: command exited with code 1\nFAIL check.js"
    });
    const same: ProviderMessage = { ...ran };
    expect(allToolResultsFailed([ran])).toBe(false);
    expect(
      allToolResultsFailed([ran, { role: "tool", tool_call_id: "x", content: "Failed: no" }])
    ).toBe(false);
    expect(allToolResultsFailed([same])).toBe(true);
  });

  it("records a write whose result text mentions a failed test", () => {
    const modified = new Map<string, string>();
    const writes = collectSuccessfulWrites(
      [call("w", "workspace_create", { path: "notes/triage.md", content: "x" })],
      [
        result("w", {
          success: true,
          path: "notes/triage.md",
          summary: "Wrote triage notes for: failed: login spec"
        })
      ],
      modified,
      new Map()
    );
    expect(writes).toEqual([{ path: "notes/triage.md", tool: "workspace_create" }]);
  });
});
