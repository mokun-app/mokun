import { describe, expect, it } from "vitest";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { shellCommandFromToolCall } from "../discovery-craft-policy.js";
import { isToolOutputArchiveCall } from "../explore-budget-policy.js";
import { parseShellCommandFromToolCall } from "../../provenance/verification-pre-guards.js";
import { parseNormalizedToolArguments } from "../../dialect/tool-arg-normalize.js";
import { canRunToolInParallel } from "../../turn/tool-call/tool-executor.js";

function call(name: string, args: string): ProviderToolCall {
  return { id: "c1", type: "function", function: { name, arguments: args } };
}

// Trailing commas are what a model emits when it slips; the airlock's parser
// repairs them, a bare JSON.parse does not.
const SLIPPED = [
  ["latin", '{"command": "ls src",}', "ls src"],
  ["cjk", '{"command": "echo 你好",}', "echo 你好"],
  ["cyrillic", '{"command": "echo привет",}', "echo привет"]
] as const;

describe("tool-call argument parsing goes through the airlock normalizer", () => {
  it.each(SLIPPED)("repairs a slipped shell command (%s)", (_script, raw, command) => {
    expect(parseShellCommandFromToolCall(call("shell_exec", raw))).toBe(command);
    expect(shellCommandFromToolCall(call("shell_exec", raw))).toBe(command);
  });

  it.each([
    ["latin", "index.html"],
    ["cjk", "页面/索引.html"],
    ["cyrillic", "страница.html"]
  ])("reads the verify target of a slipped call (%s)", (_script, path) => {
    const raw = `{"html_path": "${path}",}`;
    const args = parseNormalizedToolArguments(raw, { toolName: "workspace_browser_verify" });
    expect(args.html_path).toBe(path);
  });

  it("returns null/undefined for unparseable arguments, as before", () => {
    expect(parseShellCommandFromToolCall(call("shell_exec", "not json at all"))).toBeNull();
    expect(isToolOutputArchiveCall(call("workspace_search", "not json at all"))).toBe(false);
  });

  it("classifies a slipped read-only shell call as parallel-safe", () => {
    expect(canRunToolInParallel(call("shell_exec", '{"command": "ls",}'))).toBe(
      canRunToolInParallel(call("shell_exec", '{"command": "ls"}'))
    );
  });
});
