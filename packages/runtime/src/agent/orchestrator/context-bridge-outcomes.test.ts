import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { appendShellEffects } from "../../tools/shell/shell-effects.js";
import { extractStructuredBridgeSeed } from "./context-bridge.js";
import { extractCarriedBridgeSections } from "./context-bridge-scan.js";

const call = (id: string, name: string, args: unknown): ProviderMessage => ({
  role: "assistant",
  content: "",
  tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }]
});
const result = (id: string, content: string): ProviderMessage => ({
  role: "tool",
  tool_call_id: id,
  content
});

describe("what came of each message of the user", () => {
  it("names the files changed after it, or that none was", () => {
    const seed = extractStructuredBridgeSeed([
      { role: "user", content: "Keep the tone friendly." },
      { role: "assistant", content: "Will do." },
      { role: "user", content: "Add an option --wrap." },
      call("a", "workspace_search", { query: "wrap" }),
      result("a", '{"matches":[{"path":"src/options.ts","line":4}]}'),
      { role: "assistant", content: "It exists already." },
      { role: "user", content: "Move the counter into a file of its own." },
      call("b", "workspace_create", { path: "src/counter.ts", content: "export {};" }),
      result("b", '{"success":true,"path":"src/counter.ts"}'),
      { role: "user", content: "Correction: do not export it." },
      call("c", "shell_exec", { command: "sh tidy.sh" }),
      result("c", appendShellEffects("done", { touched: ["src/main.ts"], deleted: ["old.ts"] }))
    ]);
    expect(seed.constraints).toEqual([
      "Correction: do not export it. [then changed: src/main.ts, old.ts]",
      "Move the counter into a file of its own. [then changed: src/counter.ts]",
      "Add an option --wrap. [then: no file change recorded]",
      "Keep the tone friendly."
    ]);
    const bullets = seed.constraints.map((words) => `- ${words}`).join("\n");
    const carried = extractCarriedBridgeSections(`## User Words (verbatim)\n${bullets}`);
    expect(carried.constraints).toEqual(seed.constraints);
  });

  it("does not count a refused write", () => {
    const seed = extractStructuredBridgeSeed([
      { role: "user", content: "Write the note." },
      call("a", "workspace_create", { path: "note.md", content: "x" }),
      result("a", "Error: the write was refused")
    ]);
    expect(seed.constraints).toEqual(["Write the note. [then: no file change recorded]"]);
  });
});
