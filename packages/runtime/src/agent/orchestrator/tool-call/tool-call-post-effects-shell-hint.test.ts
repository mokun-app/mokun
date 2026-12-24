import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { appendShellEffects } from "../../../tools/shell/shell-effects.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { defaultTaskHarnessContext } from "../../greenfield-task-detection.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import {
  applyShellEditHint,
  applyShellHarnessPathNote
} from "./tool-call-post-effects-shell-hint.js";

function shellCall(id: string, command = "sed -i s/a/b/ src/app.ts"): ProviderToolCall {
  return {
    id,
    type: "function",
    function: { name: "shell_exec", arguments: JSON.stringify({ command }) }
  };
}

function build(
  servingClass: "local_fragile" | "hosted",
  touched: string[],
  tools: string[] = ["workspace_replace", "shell_exec"],
  loopCtx = new LoopTurnContext({
    taskHarness: { ...defaultTaskHarnessContext(), servingClass }
  }),
  command?: string
): { ctx: PostEffectContext; served: string[]; loopCtx: LoopTurnContext } {
  const served: string[] = [];
  const content = appendShellEffects("(exit 0)", { touched, deleted: [] });
  return {
    served,
    loopCtx,
    ctx: {
      regularCalls: [shellCall("c1", command)],
      results: [{ id: "c1", name: "shell_exec", content }],
      loopCtx,
      registryToolNames: tools,
      sink: {
        addSystemMessage: (text: string) => served.push(text),
        addStructuredControl: (key: string, state: { kind: string; summary?: string }) =>
          served.push(`${key}:${state.summary ?? ""}`)
      }
    } as unknown as PostEffectContext
  };
}

describe("applyShellEditHint", () => {
  it("tells a fragile model once that a shell-written source file belongs to workspace_replace", () => {
    const first = build("local_fragile", ["src/app.ts"]);
    applyShellEditHint(first.ctx);
    expect(first.served).toHaveLength(1);
    expect(first.served[0]).toContain("workspace_replace");
    expect(first.served[0]).toContain("src/app.ts");

    const second = build("local_fragile", ["src/other.ts"], undefined, first.loopCtx);
    applyShellEditHint(second.ctx);
    expect(second.served).toHaveLength(0);
  });

  it("names a redirect or in-place edit, not a formatter's or generator's rewrite", () => {
    const tools = ["workspace_replace", "shell_exec"];
    const heredoc = build(
      "local_fragile",
      ["src/app.ts"],
      tools,
      undefined,
      "cat > src/app.ts <<'EOF'\nx\nEOF"
    );
    applyShellEditHint(heredoc.ctx);
    expect(heredoc.served).toHaveLength(1);
    const perl = build(
      "local_fragile",
      ["src/app.ts"],
      tools,
      undefined,
      "cd /w/proj && perl -pi -e 's/a/b/' ./src/app.ts"
    );
    applyShellEditHint(perl.ctx);
    expect(perl.served).toHaveLength(1);
    for (const command of [
      "npx prettier --write src/app.ts",
      "gofmt -w src/app.ts",
      "python3 .mokun/tmp/ab12cd34/split.py"
    ]) {
      const run = build("local_fragile", ["src/app.ts"], tools, undefined, command);
      applyShellEditHint(run.ctx);
      expect(run.served, command).toHaveLength(0);
    }
  });

  it("gives a capable model nothing", () => {
    const { ctx, served } = build("hosted", ["src/app.ts"]);
    applyShellEditHint(ctx);
    expect(served).toHaveLength(0);
  });

  it("stays quiet for non-source output, or when workspace_replace is not offered", () => {
    const data = build("local_fragile", ["out/report.csv"]);
    applyShellEditHint(data.ctx);
    expect(data.served).toHaveLength(0);
    const noTool = build("local_fragile", ["src/app.ts"], ["shell_exec"]);
    applyShellEditHint(noTool.ctx);
    expect(noTool.served).toHaveLength(0);
  });
});

describe("applyShellHarnessPathNote", () => {
  function run(
    command: string,
    result: { harnessRefusal?: true; programResult?: true; programFailed?: true } = {},
    tool = "shell_exec"
  ): string[] {
    const served: string[] = [];
    const ctx = {
      regularCalls: [
        {
          id: "c1",
          type: "function",
          function: { name: tool, arguments: JSON.stringify({ command }) }
        }
      ],
      results: [{ id: "c1", name: tool, content: "(exit 0)", ...result }],
      workspaceRoot: "/work/proj",
      sink: {
        addSystemMessage: (text: string) => served.push(text),
        addStructuredControl: (key: string, state: { kind: string; summary?: string }) =>
          served.push(`${key}:${state.summary ?? ""}`)
      }
    } as unknown as PostEffectContext;
    applyShellHarnessPathNote(ctx);
    return served;
  }

  it("names a heredoc written into a Mokun-owned folder and points to scratch", () => {
    const served = run("cat > .mokun/debug.py <<'EOF'\nprint(1)\nEOF\npython .mokun/debug.py");
    expect(served).toHaveLength(1);
    expect(served[0]).toContain(".mokun/debug.py");
    expect(served[0]).toContain(".mokun/tmp/");
  });

  it("says nothing for a call that never ran or exited with a failure", () => {
    const command = "echo hi > .mokun/debug.txt";
    expect(run(command, { harnessRefusal: true })).toHaveLength(0);
    expect(run(command, { programResult: true, programFailed: true })).toHaveLength(0);
  });

  it("does not claim a write for a background start", () => {
    const served = run("echo hi > .mokun/debug.txt", {}, "shell_start");
    expect(served).toHaveLength(1);
    expect(served[0]).toContain("writes to .mokun/debug.txt");
    expect(served[0]).not.toContain("wrote");
  });

  it("stays quiet for the scratch zone, project files and settings read-only access", () => {
    expect(run("echo hi > .mokun/tmp/a.txt")).toHaveLength(0);
    expect(run("echo hi > .mokun/mockups/home/index.html")).toHaveLength(0);
    expect(run("echo hi > src/a.txt")).toHaveLength(0);
    expect(run("cat .mokun/settings.json")).toHaveLength(0);
  });
});
