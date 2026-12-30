import { describe, expect, it } from "vitest";

import type { StoreMessage } from "../contracts/store-message.js";
import { withWholeStepOutputs } from "./step-detail-fetch.js";

describe("withWholeStepOutputs", () => {
  it("puts the whole output back where the row holds a cut preview", () => {
    const text = Array.from({ length: 60 }, (_, i) => `fixture line ${i + 1}`).join("\n");
    const row: StoreMessage = {
      id: "t1",
      role: "tool",
      toolName: "shell_exec",
      text,
      createdAt: 1,
      order: 0,
      presentation: {
        kind: "tool",
        phase: "completed",
        title: "Ran command",
        summary: "Ran a command",
        icon: "terminal",
        detail: { output: { preview: text.slice(0, 40), truncated: true } }
      }
    };
    const [whole] = withWholeStepOutputs([row]);
    expect(whole?.presentation?.detail?.output).toEqual({ preview: text, truncated: false });
    expect(row.presentation?.detail?.output?.truncated).toBe(true);
  });
});
