import { rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { DialectLatchState } from "../orchestrator/host-dialect-state.js";
import { LoopTurnContext } from "../orchestrator/loop-turn/loop-turn-context.js";
import { setStructuredRunControl } from "../orchestrator/run-controls.js";
import { buildWriteRecoveryMode } from "../policy/recovery/recovery-mode.js";
import { settleTodosAtRunEnd } from "../store/agent-store-reducers.js";
import { isHarnessStopText } from "../../display-catalog/harness-stop.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { contentChunk, finishChunk, ScriptedGateway, toolCallChunk } from "./scripted-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

const SCENARIO_PROFILES = [
  {
    name: "weakLocal",
    modelId: "qwen3.6-35b-a3b",
    expectDialectOrStructuredFallback: true
  },
  {
    name: "frontier",
    modelId: "gpt-oss-120b",
    expectDialectOrStructuredFallback: false
  }
] as const;

const tmpDirs: string[] = [];

afterEach(async () => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function tempWorkspace(prefix: string): Promise<string> {
  const dir = await makeTempDir(prefix);
  tmpDirs.push(dir);
  return dir;
}

function baseConfig(
  profile: (typeof SCENARIO_PROFILES)[number],
  overrides: Record<string, unknown>
) {
  return {
    systemPrompt: "system",
    maxTurns: 20,
    modelForRole: async (role: string) => ({
      role,
      modelId: profile.modelId,
      source: "default" as const
    }),
    responseMode: "code" as const,
    enable_thinking: false,
    finalQaGateMode: "off" as const,
    ...overrides
  };
}

function joinedRequestText(messages: ProviderMessage[]): string {
  return messages.map((message) => String(message.content ?? "")).join("\n");
}

const SUBSTANTIAL_ANSWER =
  "Built the parser, wired the read path, and verified the generated output shape across the affected files. " +
  "The implementation now preserves the streaming boundaries, keeps the visible answer grounded in the actual " +
  "workspace changes, and leaves the project in a state that is ready for the next focused verification step.";

describe.each(SCENARIO_PROFILES)("loop scenarios PR 5 ($name)", (profile) => {
  it("5 — suppressed verification_follow_up is served within one turn of dominant recovery resolution", async () => {
    const orchestrator = new AgentOrchestrator(
      baseConfig(profile, {
        tools: []
      }) as never
    );
    const host = orchestrator as unknown as {
      run: { activeLoopCtx: LoopTurnContext; attachLoopCtx(loopCtx: LoopTurnContext): void };
      activeRunControls: Map<string, unknown>;
      withRunControls(messages: ProviderMessage[]): ProviderMessage[];
    };
    host.run.attachLoopCtx(new LoopTurnContext());
    host.run.activeLoopCtx.qaGateState.anchorRecoveryRequired = true;

    setStructuredRunControl(
      orchestrator as never,
      "write-recovery",
      {
        kind: "recovery-mode",
        mode: buildWriteRecoveryMode("src/a.ts")
      },
      {
        isResolved: (ctx) => !ctx.anchorRecoveryRequired
      }
    );
    setStructuredRunControl(
      orchestrator as never,
      "auto-verify",
      {
        kind: "advisory",
        family: "verification_follow_up",
        summary: "[AUTO VERIFY] all checks passed",
        exitCondition: "verification stays green"
      },
      { oneShot: true }
    );

    const seed = [{ role: "system", content: "system" }] as ProviderMessage[];
    const first = host.withRunControls(seed);
    expect(joinedRequestText(first)).not.toContain("[AUTO VERIFY]");

    host.run.activeLoopCtx.qaGateState.anchorRecoveryRequired = false;
    const second = host.withRunControls(seed);
    expect(joinedRequestText(second)).toContain("[AUTO VERIFY]");
    expect(host.activeRunControls.has("write-recovery")).toBe(false);
  });

  it("6 — turn_ended fires exactly once per turn across a six-turn run", async () => {
    const workspaceRoot = await tempWorkspace(`mokun-sc6-${profile.name}-`);
    const gateway = new ScriptedGateway([
      { toolCalls: [{ name: "workspace_ls", arguments: {} }] },
      { toolCalls: [{ name: "workspace_read", arguments: { path: "src/a.ts" } }] },
      { toolCalls: [{ name: "workspace_ls", arguments: {} }] },
      { toolCalls: [{ name: "workspace_read", arguments: { path: "src/b.ts" } }] },
      { toolCalls: [{ name: "workspace_ls", arguments: {} }] },
      { content: "Final answer after six turns." }
    ]);
    const turnEnded: Array<string | undefined> = [];
    const statuses: string[] = [];

    const orchestrator = new AgentOrchestrator(
      baseConfig(profile, {
        gateway,
        workspaceRoot,
        tools: [
          { name: "workspace_ls", description: "list", execute: async () => "Listed ." },
          {
            name: "workspace_read",
            description: "read",
            execute: async () => "export const x = 1;"
          }
        ]
      }) as never
    );
    orchestrator.on((event) => {
      if (event.type === "turn_ended") turnEnded.push(event.content);
      if (event.type === "status") statuses.push(event.status);
    });

    const output = await orchestrator.execute("Run the six-turn scenario", undefined, "main");

    expect(output).toContain("Final answer after six turns.");
    expect(gateway.turnsServed).toBe(6);
    expect(turnEnded).toHaveLength(6);
    expect(statuses).not.toContain("error");
  });

  it("7 — empty-response graceful stop closes the turn and never errors", async () => {
    const workspaceRoot = await tempWorkspace(`mokun-sc7-${profile.name}-`);
    const statuses: string[] = [];
    const turnEnded: string[] = [];
    const gateway = new ScriptedGateway([
      {
        chunks: [
          contentChunk(SUBSTANTIAL_ANSWER),
          toolCallChunk({ name: "workspace_ls", arguments: {} }),
          finishChunk("tool_calls")
        ]
      },
      {
        chunks: [{ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }]
      }
    ]);

    const orchestrator = new AgentOrchestrator(
      baseConfig(profile, {
        gateway,
        workspaceRoot,
        tools: [{ name: "workspace_ls", description: "list", execute: async () => "Listed ." }]
      }) as never
    );
    orchestrator.on((event) => {
      if (event.type === "status") statuses.push(event.status);
      if (event.type === "turn_ended" && event.content) turnEnded.push(event.content);
    });

    const output = await orchestrator.execute("Build and finish gracefully.", undefined, "main");

    expect(output).toContain(SUBSTANTIAL_ANSWER);
    expect(turnEnded.some((content) => content.includes(SUBSTANTIAL_ANSWER))).toBe(true);
    expect(statuses).toContain("closed");
    expect(statuses).not.toContain("error");
  });

  it("8 — max-turns boundary on a genuine answer does not append a contradictory halt", async () => {
    const workspaceRoot = await tempWorkspace(`mokun-sc8-${profile.name}-`);
    const statuses: string[] = [];
    const gateway = new ScriptedGateway([{ content: "The parser is done." }]);

    const orchestrator = new AgentOrchestrator(
      baseConfig(profile, {
        gateway,
        workspaceRoot,
        maxTurns: 1,
        tools: [{ name: "workspace_read", description: "read", execute: async () => "file" }]
      }) as never
    );
    orchestrator.on((event) => {
      if (event.type === "status") statuses.push(event.status);
    });

    const output = await orchestrator.execute("Finish in one turn.", undefined, "main");

    expect(output).toContain("The parser is done.");
    expect(output).not.toContain("Maximum turn limit reached");
    expect(statuses).not.toContain("error");
  });

  // Harness-Integrity L10: the in-band / structured dialect is a SESSION latch
  // (released at compaction or on a model switch), so a model that needed it
  // does not re-pay the CONFIG-SWITCH re-prefill every submit. Recovery prose
  // and error text from submit one must still not leak into submit two.
  it("9 — the dialect latch survives the next submit; recovery text does not leak", async () => {
    const workspaceRoot = await tempWorkspace(`mokun-sc9-${profile.name}-`);
    const gateway = new ScriptedGateway([
      {
        chunks: [
          {
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: "broken",
                      type: "function",
                      function: { name: "workspace_ls", arguments: "{ this is not json" }
                    }
                  ]
                } as never,
                finish_reason: null
              }
            ]
          },
          finishChunk()
        ]
      },
      { content: '<tool_call>\n{"name":"workspace_ls","arguments":{}}\n</tool_call>' },
      { content: "Submit one done." },
      { toolCalls: [{ name: "workspace_ls", arguments: {} }] },
      { content: "Submit two done." }
    ]);

    const orchestrator = new AgentOrchestrator(
      baseConfig(profile, {
        gateway,
        workspaceRoot,
        tools: [{ name: "workspace_ls", description: "list", execute: async () => "Listed ." }]
      }) as never
    );

    await orchestrator.execute("First submit triggers fallback.", undefined, "main");
    const firstSubmitRequestCount = gateway.requests.length;
    await orchestrator.execute("Second submit is clean.", undefined, "main");

    const firstSubmitRequests = gateway.requests.slice(0, firstSubmitRequestCount);
    const secondSubmitRequest = gateway.requests[firstSubmitRequestCount]!;
    const secondSubmitText = joinedRequestText(secondSubmitRequest.messages);

    expect(
      firstSubmitRequests.some(
        (request) =>
          request.response_format !== undefined ||
          request.messages.some((message) =>
            String(message.content ?? "").includes("## Available tools")
          )
      )
    ).toBe(true);
    const lastFirstSubmitRequest = firstSubmitRequests[firstSubmitRequests.length - 1]!;
    const firstSubmitEndedLatched =
      lastFirstSubmitRequest.response_format !== undefined ||
      joinedRequestText(lastFirstSubmitRequest.messages).includes("## Available tools");
    const secondSubmitLatched =
      secondSubmitRequest.response_format !== undefined ||
      secondSubmitText.includes("## Available tools");
    // Same latch state as the end of submit one — no flip back to native.
    expect(secondSubmitLatched).toBe(firstSubmitEndedLatched);
    expect(secondSubmitText).not.toContain("Tool call was incomplete or malformed");
  }, 30_000);

  it("9b — compaction releases the dialect latch", async () => {
    const host = { dialect: new DialectLatchState() };
    host.dialect.adoptInband("xml");
    host.dialect.adoptStructuredTools("workspace_ls");
    host.dialect.reset();
    expect(host.dialect.structuredToolFallbackActive).toBe(false);
    expect(host.dialect.inbandDialectActive).toBeUndefined();
    expect(host.dialect.structuredToolModeInstructionInjected).toBe(false);
  });

  it("10 — QA exhaustion harness stop keeps todos open and matches the stop classifier", async () => {
    const workspaceRoot = await tempWorkspace(`mokun-sc10-${profile.name}-`);
    const brokenPage = [
      "<!doctype html>",
      "<html>",
      // A missing local module is a fact-check failure (integration) — the only
      // kind of final auto-verify failure that holds Done.
      '<head><title>Interactive demo</title><script type="module" src="./missing.js"></script></head>',
      "<body>",
      '<main id="app">',
      '<button id="go">Go</button>',
      '<p id="status">Ready</p>',
      '<ul id="log"></ul>',
      "</main>",
      "<script>",
      "const missing = undefined;",
      "missing[0];",
      "const log = document.getElementById('log');",
      "function append(line) {",
      "  const item = document.createElement('li');",
      "  item.textContent = line;",
      "  log?.appendChild(item);",
      "}",
      "document.getElementById('go')?.addEventListener('click', () => {",
      "  append('clicked');",
      "  document.getElementById('status').textContent = 'Clicked';",
      "});",
      "append('boot');",
      "</script>",
      "</body>",
      "</html>"
    ].join("\n");
    const todos = [{ id: "1", content: "Ship feature", status: "in_progress" as const }];
    let requestCount = 0;
    const gateway = {
      async *streamChatCompletion() {
        requestCount++;
        if (requestCount === 1) {
          yield toolCallChunk({
            name: "workspace_create",
            arguments: {
              path: "index.html",
              content: brokenPage
            },
            id: "write-broken-page"
          });
          // A manifest change makes this a `major` change — the only tier the
          // proportional default runs the final verification tier for.
          yield toolCallChunk(
            {
              name: "workspace_create",
              arguments: {
                path: "package.json",
                content: JSON.stringify({ name: "demo", private: true, type: "module" })
              },
              id: "write-manifest"
            },
            1
          );
          yield finishChunk("tool_calls");
          return;
        }
        yield contentChunk("Everything is complete and verified with zero errors.");
        yield finishChunk();
      }
    };

    const orchestrator = new AgentOrchestrator(
      baseConfig(profile, {
        gateway,
        workspaceRoot,
        finalQaGateMode: "proportional",
        // Leave enough turns for the unchanged integration failure to exhaust.
        maxTurns: 12,
        tools: [
          {
            name: "workspace_create",
            description: "create file",
            execute: async (raw: string) => {
              const args = JSON.parse(raw) as { path: string; content: string };
              await writeFile(path.join(workspaceRoot, args.path), args.content, "utf8");
              return JSON.stringify({ success: true, path: args.path });
            }
          },
          {
            name: "workspace_browser_verify",
            description: "verify browser",
            execute: async () => JSON.stringify({ success: false })
          }
        ]
      }) as never
    );

    const output = await orchestrator.execute(
      "Update index.html as a standalone interactive page that opens directly, and verify it before finishing.",
      undefined,
      "main"
    );
    expect(isHarnessStopText(output)).toBe(true);
    expect(settleTodosAtRunEnd(todos).map((todo) => todo.status)).toEqual(["pending"]);
    // The kept-visible report is not quoted a second time under the status.
    expect(output).not.toContain("Everything is complete and verified");
    expect(output).toContain("Verification still failing after");
    expect(output).toContain("not claiming done");
  }, 30_000);
});
