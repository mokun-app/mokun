import path from "node:path";
import { describe, expect, it } from "vitest";

import { claudeHookCalls } from "./claude-hook-io.js";

const ROOT = path.resolve("/work/shop");
const call = (tool_name: string, tool_input: Record<string, unknown>, more = {}) =>
  claudeHookCalls(
    { tool_name, tool_input, tool_input_raw: JSON.stringify(tool_input), ...more },
    ROOT
  );

describe("claudeHookCalls", () => {
  it("shows a shell command as Bash and puts a changed command back", () => {
    const [bash] = call("shell_exec", { command: "npm test", timeout_ms: 9000, escalate: true });
    expect(bash?.input).toEqual({
      tool_name: "Bash",
      tool_input: { command: "npm test", timeout: 9000, run_in_background: false }
    });
    expect(bash?.restore?.({ command: "npm test -- --run" })).toEqual({
      command: "npm test -- --run",
      timeout_ms: 9000,
      escalate: true
    });
  });

  it("gives a new file and an edit their absolute path and Claude's fields", () => {
    expect(call("workspace_create", { path: "src/a.ts", content: "x" })[0]?.input).toEqual({
      tool_name: "Write",
      tool_input: { file_path: path.join(ROOT, "src/a.ts"), content: "x" }
    });
    const [edit] = call("workspace_replace", { path: "a.ts", old_string: "1", new_string: "2" });
    expect(edit?.input).toEqual({
      tool_name: "Edit",
      tool_input: {
        file_path: path.join(ROOT, "a.ts"),
        old_string: "1",
        new_string: "2",
        replace_all: false
      }
    });
    expect(
      edit?.restore?.({ file_path: path.join(ROOT, "a.ts"), old_string: "1", new_string: "3" })
    ).toEqual({ path: "a.ts", old_string: "1", new_string: "3" });
  });

  it("runs once per file for an edit of several files and offers no rewrite of it", () => {
    const calls = call("workspace_replace", {
      edits: [
        { path: "a.ts", old_string: "1", new_string: "2" },
        { path: "b.ts", old_string: "3", new_string: "4" },
        { path: "a.ts", old_string: "5", new_string: "6" }
      ]
    });
    expect(calls.map(({ input }) => input.tool_input)).toEqual([
      {
        file_path: path.join(ROOT, "a.ts"),
        old_string: "1\n5",
        new_string: "2\n6",
        replace_all: false
      },
      {
        file_path: path.join(ROOT, "b.ts"),
        old_string: "3",
        new_string: "4",
        replace_all: false
      }
    ]);
    expect(calls[0]?.restore?.({ new_string: "other" })).toBeUndefined();
  });

  it("names every file of a patch, also deleted and moved ones", () => {
    const patch = [
      "*** Begin Patch",
      "*** Add File: new.ts",
      "+hello",
      "*** Delete File: gone.ts",
      "*** Update File: old.ts",
      "*** Move to: moved.ts",
      "@@",
      "-a",
      "+b",
      "*** End Patch"
    ].join("\n");
    const seen = call("workspace_replace", { patch }).map(({ input }) => [
      input.tool_name,
      path.basename((input.tool_input as { file_path: string }).file_path)
    ]);
    expect(seen).toEqual([
      ["Write", "new.ts"],
      ["Edit", "gone.ts"],
      ["Edit", "old.ts"],
      ["Edit", "moved.ts"]
    ]);
  });

  it.each([
    ["workspace_append", { path: "a.ts", content: "x" }],
    ["workspace_edit_anchored", { files: [{ path: "a.ts", edits: [{ anchor: "q", text: "x" }] }] }],
    ["workspace_replace_symbol", { replacements: [{ path: "a.ts", symbol: "f", text: "x" }] }],
    ["workspace_rename_symbol", { existing_symbol: "q", new_symbol: "x", paths: ["a.ts"] }]
  ])("shows %s as an edit of its file", (tool, args) => {
    const calls = call(tool, args);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.input.tool_name).toBe("Edit");
    expect(calls[0]?.input.tool_input).toMatchObject({
      file_path: path.join(ROOT, "a.ts"),
      new_string: "x"
    });
  });

  it("hands results over in Claude's shape and a failure as its error", () => {
    const command = { command: "ls" };
    expect(call("shell_exec", command, { tool_response: "a.ts" })[0]?.input.tool_response).toEqual({
      stdout: "a.ts",
      stderr: "",
      interrupted: false,
      isImage: false
    });
    const failed = { tool_response: "boom", hook_event_name: "PostToolUseFailure" };
    const input = call("shell_exec", command, failed)[0]?.input;
    expect(input?.error).toBe("boom");
    expect(input).not.toHaveProperty("tool_response");
  });

  it("spells an MCP tool Claude's way and leaves other tools and events alone", () => {
    expect(call("mcp_memory_read_graph", {})[0]?.input.tool_name).toBe("mcp__memory__read_graph");
    expect(call("todo_write", { a: 1 })[0]?.input.tool_name).toBe("todo_write");
    expect(claudeHookCalls({ prompt: "hi" }, ROOT)).toEqual([{ input: { prompt: "hi" } }]);
  });
});
