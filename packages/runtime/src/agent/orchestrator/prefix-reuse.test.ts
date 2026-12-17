import { rmSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";

import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import { measurePrefixReuse, renderRequestView, type RequestView } from "./prefix-reuse.js";
import { AgentOrchestrator } from "../orchestrator.js";
import { EPHEMERAL_TAIL_BYTE_BUDGET } from "./run-control-pressure.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { ScriptedGateway } from "../loop-scenarios/scripted-gateway.js";

/**
 * Default root for mock runs: without it the orchestrator falls back to
 * process.cwd() — the monorepo — and the contract scan walks the whole repo.
 */
const TEST_WORKSPACE_ROOT = makeTempDirSync("mokun-orch-test-");
afterAll(() => rmSync(TEST_WORKSPACE_ROOT, { recursive: true, force: true }));

/**
 * Prefix-reuse regressions for the live request shape. The ephemeral tail is
 * clamped to `EPHEMERAL_TAIL_BYTE_BUDGET` at serve time (`withRunControls`).
 */

const TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "workspace_read",
      description: "Read a file",
      parameters: { type: "object", properties: { path: { type: "string" } } }
    }
  }
];

const KW = '{"preserve_thinking":true}';
const BIG_SYSTEM = `You are Mokun, an autonomous coding agent.\n${"Rule. ".repeat(400)}`;

const system = (text: string): ProviderMessage => ({ role: "system", content: text });
const user = (text: string): ProviderMessage => ({ role: "user", content: text });
const assistant = (text: string): ProviderMessage => ({ role: "assistant", content: text });

describe("measurePrefixReuse render reuse", () => {
  it("renders a chained view the same as a fresh render and classifies unchanged", () => {
    const turn1: RequestView = {
      messages: [system(BIG_SYSTEM), user("Build it")],
      tools: TOOLS,
      templateKwargs: KW
    };
    const turn2: RequestView = {
      messages: [...turn1.messages, assistant("Working.")],
      tools: TOOLS,
      templateKwargs: KW
    };
    const turn3: RequestView = {
      messages: [...turn2.messages, user("More")],
      tools: [...TOOLS],
      templateKwargs: KW
    };
    const first = measurePrefixReuse(turn1, turn2);
    const second = measurePrefixReuse(turn2, turn3);
    expect(second.previousRender).toBe(first.nextRender);
    expect(second.previousRender).toBe(renderRequestView(turn2));
    expect(second.nextRender).toBe(renderRequestView(turn3));
    expect(second.turnClass).toBe("normal");
    expect(
      measurePrefixReuse(turn3, { ...turn3, templateKwargs: '{"preserve_thinking":false}' })
        .turnClass
    ).toBe("CONFIG-SWITCH");
  });
});

describe("measurePrefixReuse (6-17)", () => {
  it("asserts >98% reuse for an append-only tool-loop turn", () => {
    const base: ProviderMessage[] = [
      system(BIG_SYSTEM),
      user("Create a self-contained index.html canvas game"),
      assistant("Writing the file now."),
      {
        role: "tool",
        content: JSON.stringify({ ok: true, bytes: 1800, path: "index.html" }),
        tool_call_id: "call_1"
      }
    ];
    const prev = { messages: base, tools: TOOLS, templateKwargs: KW };
    // Tiny append — typical mid-loop growth after a long cached prefix.
    const next = {
      messages: [...base, assistant("Done.")],
      tools: TOOLS,
      templateKwargs: KW
    };
    const result = measurePrefixReuse(prev, next);
    expect(result.turnClass).toBe("normal");
    expect(result.reusePercent).toBeGreaterThan(98);
  });

  it("detects a mid-history rewrite as HISTORY-REWRITE / low reuse", () => {
    const prev = {
      messages: [system(BIG_SYSTEM), user("Create index.html"), assistant("v1 plan")],
      tools: TOOLS,
      templateKwargs: KW
    };
    // Rewrite early history (system) — LCP stops inside msg0 after tools head.
    const next = {
      messages: [
        system(BIG_SYSTEM.replace("Mokun", "NOT-MOKUN")),
        user("Create index.html"),
        assistant("v1 plan"),
        user("continue")
      ],
      tools: TOOLS,
      templateKwargs: KW
    };
    const result = measurePrefixReuse(prev, next);
    expect(result.reusePercent).toBeLessThan(60);
    expect(result.turnClass).toBe("HISTORY-REWRITE");
  });

  it("keeps a large tool-result append as normal even when reusePercent of next is low", () => {
    const head: ProviderMessage[] = [
      system(BIG_SYSTEM),
      user("What would you improve on this site?"),
      {
        role: "system",
        content: "<system-reminder>\n[TOOL CONTEXT]\nMCP loaded.\n</system-reminder>"
      }
    ];
    const prev = { messages: head, tools: TOOLS, templateKwargs: KW };
    const dump = `1: Word§${"x".repeat(80)}\n`.repeat(800);
    const next: RequestView = {
      messages: [
        ...head,
        assistant("Reading the files."),
        { role: "tool", content: dump, tool_call_id: "call_1" },
        {
          role: "system",
          content: "<system-reminder>\n[RECOVERY MODE: discovery_craft]\n</system-reminder>"
        }
      ],
      tools: TOOLS,
      templateKwargs: KW
    };
    const result = measurePrefixReuse(prev, next);
    expect(result.reusePercent).toBeLessThan(60);
    expect(result.turnClass).toBe("normal");
  });

  it("flags CONFIG-SWITCH when tools or kwargs change", () => {
    const prev = {
      messages: [system(BIG_SYSTEM), user("hi")],
      tools: TOOLS,
      templateKwargs: KW
    };
    const nextTools: ProviderToolDefinition[] = [
      ...TOOLS,
      {
        type: "function",
        function: { name: "web_search", parameters: { type: "object", properties: {} } }
      }
    ];
    expect(
      measurePrefixReuse(prev, {
        messages: prev.messages,
        tools: nextTools,
        templateKwargs: KW
      }).turnClass
    ).toBe("CONFIG-SWITCH");

    expect(
      measurePrefixReuse(prev, {
        messages: prev.messages,
        tools: TOOLS,
        templateKwargs: '{"enable_thinking":false}'
      }).turnClass
    ).toBe("CONFIG-SWITCH");
  });
});

/**
 * The metric above only proves the ruler is straight. This one puts the real
 * orchestrator on it: a live tool loop, the real assemble path, the real
 * ephemeral tail — and asserts the prefix stays append-only across turns.
 *
 * The assertion is deliberately NOT a reuse percentage. Reuse depends on the
 * size ratio between the cached head and the re-served tail, so a percentage
 * gate would encode this fixture's proportions instead of the invariant. What
 * must hold is L11 itself: system prompt, tool block, and every history message
 * before the ephemeral tail stay byte-identical from turn to turn. A rewrite
 * costs every token after it, which is why editing near the front is never
 * economical (AGENTS.md, KV discipline).
 *
 * Without this, a re-introduced per-turn system-prompt variant or a tool-block
 * flap (2-06, 6-19/6-20) stays green in CI and only shows up as a cold prefill
 * on someone's machine.
 */
describe("prefix stability across a real tool loop (6-17)", () => {
  const BIG_PROMPT = `You are Mokun, an autonomous coding agent.\n${"Rule. ".repeat(400)}`;

  interface CapturedRequest {
    messages: ProviderMessage[];
    tools?: ProviderToolDefinition[] | undefined;
    templateKwargs: string;
  }

  /**
   * The whole served request is the cached head: run controls are written into
   * history, so nothing trails a request that the next one moves.
   */
  function cachedHead(request: CapturedRequest): ProviderMessage[] {
    return request.messages;
  }

  it("never rewrites the head; every request is a prefix of the next", async () => {
    const captured: CapturedRequest[] = [];
    let turn = 0;
    const gateway = {
      async *streamChatCompletion(request: {
        messages: ProviderMessage[];
        tools?: ProviderToolDefinition[];
        enable_thinking?: boolean;
      }) {
        captured.push({
          messages: request.messages,
          tools: request.tools,
          templateKwargs: JSON.stringify({ enable_thinking: request.enable_thinking !== false })
        });
        turn += 1;
        if (turn <= 2) {
          yield {
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: `call-${turn}`,
                      function: {
                        name: "workspace_probe",
                        arguments: JSON.stringify({ path: `src/file-${turn}.ts` })
                      }
                    }
                  ]
                },
                finish_reason: null
              }
            ]
          };
          yield { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] };
          return;
        }
        yield {
          choices: [
            {
              index: 0,
              delta: {
                content: "Both files expose the same helper signature, so nothing needs changing."
              },
              finish_reason: null
            }
          ]
        };
        yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
      }
    };

    const probe = {
      name: "workspace_probe",
      description: "Read a file and report its contents",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "Workspace-relative path" } },
        required: ["path"]
      },
      execute: async () => "export const helper = (value: string): string => value.trim();"
    };

    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      finalQaGateMode: "off",
      gateway: gateway as never,
      systemPrompt: BIG_PROMPT,
      tools: [probe],
      responseMode: "code",
      maxTurns: 5,
      modelForRole: async (role) => ({ role, modelId: "test", source: "default" as const })
    });

    await orchestrator.execute("Compare the shared helper in both files.", undefined, "main");

    expect(captured.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < captured.length; i++) {
      const previous = captured[i - 1]!;
      const next = captured[i]!;

      // Tool block and template kwargs are the absolute front of the prefix:
      // one changed byte there is a full cold prefill (Lauf Q, req 33).
      expect(JSON.stringify(next.tools), `turn ${i}: tool block changed`).toBe(
        JSON.stringify(previous.tools)
      );
      expect(next.templateKwargs, `turn ${i}: template kwargs changed`).toBe(
        previous.templateKwargs
      );

      // The head only ever grows, and never in place.
      const head = cachedHead(previous);
      const nextHead = cachedHead(next);
      expect(nextHead.length, `turn ${i}: head shrank`).toBeGreaterThanOrEqual(head.length);
      const headResult = measurePrefixReuse(
        { messages: head },
        { messages: nextHead.slice(0, head.length) }
      );
      expect(
        headResult.reusePercent,
        `turn ${i}: head rewritten, only ${headResult.reusePercent.toFixed(1)}% byte-identical`
      ).toBe(100);
    }

    // Guard against a vacuous pass: if the loop never appended, the comparison
    // above would hold trivially and the test would prove nothing.
    expect(cachedHead(captured.at(-1)!).length).toBeGreaterThan(cachedHead(captured[0]!).length);
  });

  it("catches an in-place history rewrite", () => {
    const head: ProviderMessage[] = [
      system(BIG_PROMPT),
      user("Compare the shared helper in both files."),
      assistant("Reading the first file."),
      { role: "tool", content: "export const helper = 1;", tool_call_id: "call-1" }
    ];
    // Same shape a compaction/dedup rewrite produces: an earlier message is
    // replaced in place rather than appended after.
    const rewritten = [...head];
    rewritten[3] = { role: "tool", content: "[stubbed: see earlier read]", tool_call_id: "call-1" };
    const result = measurePrefixReuse({ messages: head }, { messages: rewritten });
    expect(result.reusePercent).toBeLessThan(100);
    expect(result.turnClass).toBe("HISTORY-REWRITE");
  });

  it("keeps the per-turn tail cost within the AGENTS.md byte budget", async () => {
    const tails: number[] = [];
    let turn = 0;
    const gateway = {
      async *streamChatCompletion(request: { messages: ProviderMessage[] }) {
        const msgs = request.messages;
        let end = msgs.length;
        while (end > 1 && msgs[end - 1]?.role === "system") end -= 1;
        tails.push(
          msgs
            .slice(end)
            .map((m) => String(m.content ?? ""))
            .join("\n").length
        );
        turn += 1;
        if (turn <= 2) {
          yield {
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: `call-${turn}`,
                      function: {
                        name: "workspace_probe",
                        arguments: JSON.stringify({ path: `src/file-${turn}.ts` })
                      }
                    }
                  ]
                },
                finish_reason: null
              }
            ]
          };
          yield { choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] };
          return;
        }
        yield {
          choices: [{ index: 0, delta: { content: "Both helpers match." }, finish_reason: null }]
        };
        yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
      }
    };
    const probe = {
      name: "workspace_probe",
      description: "Read a file and report its contents",
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "Workspace-relative path" } },
        required: ["path"]
      },
      execute: async () => "export const helper = 1;"
    };
    const orchestrator = new AgentOrchestrator({
      workspaceRoot: TEST_WORKSPACE_ROOT,
      finalQaGateMode: "off",
      gateway: gateway as never,
      systemPrompt: BIG_PROMPT,
      tools: [probe],
      responseMode: "code",
      maxTurns: 5,
      modelForRole: async (role) => ({ role, modelId: "test", source: "default" as const })
    });
    await orchestrator.execute("Compare the shared helper in both files.", undefined, "main");

    // Turn 1 trailing systems include first-serve history notices (map/contracts
    // go append-only into history, not the clamped run-control tail). The budget
    // applies to the *re-served* suffix on later turns.
    expect(tails.length).toBeGreaterThan(1);
    const reserved = tails.slice(1);
    const worst = Math.max(...reserved);
    expect(worst, `ephemeral tail grew to ${worst} bytes per turn`).toBeLessThanOrEqual(
      EPHEMERAL_TAIL_BYTE_BUDGET
    );
  });
});

describe("Context Epoch admit (prefix-reuse soak)", () => {
  it("mode Mid-Conversation notice is append-only (previous request is a prefix)", () => {
    const base: ProviderMessage[] = [
      system(BIG_SYSTEM),
      user("Continue the refactor"),
      assistant("Next I'll update the helper.")
    ];
    const notice: ProviderMessage = {
      role: "system",
      content:
        "<system-reminder>\n[AGENT MODE — coder / code]\nOperate carefully.\n</system-reminder>"
    };
    const prev = { messages: base, tools: TOOLS, templateKwargs: KW };
    const next = {
      messages: [...base, notice, user("ok")],
      tools: TOOLS,
      templateKwargs: KW
    };
    const result = measurePrefixReuse(prev, next);
    expect(result.turnClass).toBe("normal");
    // Exact KV property: the prior request bytes are an unchanged prefix of the
    // next request — admit notices must not rewrite msg0 / early history.
    expect(result.commonPrefixBytes).toBe(result.previousRender.length);
    expect(result.nextRender.startsWith(result.previousRender)).toBe(true);
  });
});

describe("mid-run steer (D1) is append-only", () => {
  const RED_PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64"
  );
  const imageBlocks = (messages: ProviderMessage[]) =>
    messages.filter(
      (m) =>
        Array.isArray(m.content) &&
        (m.content as Array<{ type: string }>).some((block) => block.type === "image_url")
    );

  it("appends the steered message after the tool result; earlier request bytes never change", async () => {
    const { writeFileSync } = await import("node:fs");
    const path = await import("node:path");
    const imgPath = path.join(TEST_WORKSPACE_ROOT, "steer-red.png");
    writeFileSync(imgPath, RED_PNG);
    const pending: string[] = [];
    // Steer between turn 2 and 3: turn 1 → 2 may relocate derived context
    // (Quiet-Turn Q9, see the tool-loop test above) and is not the subject.
    const gateway = new ScriptedGateway([
      { toolCalls: [{ name: "lookup", arguments: { q: "color" }, id: "call_1" }] },
      {
        toolCalls: [{ name: "lookup", arguments: { q: "shade" }, id: "call_2" }],
        afterStream: () => pending.push("Also check the border colour.")
      },
      { content: "The image is red; the border too." }
    ]);
    const orchestrator = new AgentOrchestrator({
      systemPrompt: `You are Mokun.\n${"Rule. ".repeat(200)}`,
      maxTurns: 5,
      gateway: gateway as never,
      workspaceRoot: TEST_WORKSPACE_ROOT,
      modelForRole: async (role: string) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default" as const
      }),
      responseMode: "code",
      finalQaGateMode: "off",
      tools: [{ name: "lookup", description: "lookup", execute: async () => "nothing" }],
      takeSteerMessages: () => pending.splice(0)
    } as never);

    await orchestrator.execute("What colour is this image?", [
      {
        id: "att-steer",
        sessionId: "s",
        originalPath: imgPath,
        tempPath: imgPath,
        mimeType: "image/png",
        extension: ".png",
        sizeBytes: RED_PNG.length,
        width: 1,
        height: 1,
        createdAt: 1
      }
    ]);

    const first = gateway.requests[1]!.messages;
    const second = gateway.requests[2]!.messages;
    // The run's image rides on the message it was sent with — once.
    expect(imageBlocks(first)).toHaveLength(1);
    expect(imageBlocks(second)).toHaveLength(1);
    const steerIndex = second.findIndex(
      (m) => m.role === "user" && m.content === "Also check the border colour."
    );
    const toolIndex = second.findLastIndex((m) => m.role === "tool");
    expect(toolIndex).toBeGreaterThan(-1);
    expect(steerIndex).toBeGreaterThan(toolIndex);
    // Structured run control (4.5), not prose around the user's words.
    expect(
      second.slice(steerIndex + 1).some((m) => String(m.content).includes("[USER INPUT MID-RUN]"))
    ).toBe(true);
    // KV: the first request's cached head is a byte-identical prefix of the second.
    const head = first;
    expect(JSON.stringify(second.slice(0, head.length))).toBe(JSON.stringify(head));
  });
});

describe("renderMessage covers every serialized field", () => {
  it("renders name, reasoning_content and image identity", () => {
    const base: ProviderMessage = { role: "assistant", content: "ok" };
    const render = (message: ProviderMessage) => renderRequestView({ messages: [message] });
    expect(render({ ...base, name: "a" })).not.toBe(render({ ...base, name: "b" }));
    expect(render({ ...base, reasoning_content: "x" })).not.toBe(
      render({ ...base, reasoning_content: "y" })
    );
    const image = (url: string): ProviderMessage => ({
      role: "user",
      content: [{ type: "image_url", image_url: { url } }]
    });
    expect(render(image("data:image/png;base64,AAAA"))).not.toBe(
      render(image("data:image/png;base64,BBBB"))
    );
  });
});
