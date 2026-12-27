import { describe, expect, it } from "vitest";

import { ToolRegistry } from "../tool-registry.js";
import { executeToolCalls } from "../turn/tool-call/tool-executor.js";
import {
  reportToolProgress,
  type ToolProgressUpdate
} from "../../display-catalog/tool-progress.js";

describe("tool executor → onProgress", () => {
  it("hands every report of a running tool to onProgress with its call", async () => {
    const registry = new ToolRegistry();
    registry.register({
      name: "slow_tool",
      type: "function",
      function: { name: "slow_tool", parameters: { type: "object" } },
      parameters: { type: "object" },
      execute: async () => {
        reportToolProgress({ activity: "step 1" });
        reportToolProgress({ pages: [{ url: "https://a.test/1", title: "Page" }] });
        return "done";
      }
    });
    const progress: Array<[string, ToolProgressUpdate]> = [];
    await executeToolCalls(
      [{ id: "call-7", type: "function", function: { name: "slow_tool", arguments: "{}" } }],
      registry,
      [],
      { onProgress: (toolCall, update) => progress.push([toolCall.id, update]) }
    );
    expect(progress).toEqual([
      ["call-7", { activity: "step 1" }],
      ["call-7", { pages: [{ url: "https://a.test/1", title: "Page" }] }]
    ]);
  });
});
