import { describe, expect, it } from "vitest";

import { DURABLE_TOOL_EFFECTS, incognitoRefusal } from "./durable-effects.js";
import { executeBuiltinTool } from "./definitions/handlers/builtin-tool-executor.js";
import type { BuiltinToolExecutorDeps } from "./definitions/handlers/builtin-tool-executor.js";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";

/** Every builtin that writes outside the chat it runs in. */
const WRITES_BEYOND_THE_CHAT = [
  "extract_memory",
  "update_project_instructions",
  "save_project_document",
  "synthesize_skill",
  "send_session_message"
];

function call(name: string): ProviderToolCall {
  return { id: "c1", type: "function", function: { name, arguments: "{}" } };
}

describe("durable tool effects", () => {
  it("declares every tool known to write outside the chat", () => {
    expect(Object.keys(DURABLE_TOOL_EFFECTS).sort()).toEqual([...WRITES_BEYOND_THE_CHAT].sort());
  });

  it("refuses each durable tool in an incognito chat with one message", () => {
    for (const name of WRITES_BEYOND_THE_CHAT) {
      const result = JSON.parse(incognitoRefusal(name, true) ?? "{}") as {
        success: boolean;
        error: string;
      };
      expect(result.success).toBe(false);
      expect(result.error).toMatch(
        new RegExp(
          `^This chat is incognito: ${name} would keep .+ beyond it, so it was not run\\.$`
        )
      );
    }
  });

  it("allows durable tools in a normal chat and other tools in an incognito one", () => {
    for (const name of WRITES_BEYOND_THE_CHAT) {
      expect(incognitoRefusal(name, false)).toBeUndefined();
      expect(incognitoRefusal(name, undefined)).toBeUndefined();
    }
    expect(incognitoRefusal("workspace_read", true)).toBeUndefined();
  });

  it("is applied by the builtin executor before any handler runs", async () => {
    const deps = { workspaceRoot: "/nonexistent", incognito: true } as BuiltinToolExecutorDeps;
    for (const name of WRITES_BEYOND_THE_CHAT) {
      const out = JSON.parse(await executeBuiltinTool(deps, call(name))) as { error: string };
      expect(out.error).toContain("This chat is incognito");
    }
  });
});
