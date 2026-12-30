/**
 * KV inventory: every request the loop sends starts with the previous request's
 * cacheable head, byte for byte — whatever steering the harness adds.
 *
 * `prefix-reuse.test.ts` proves the ruler on a quiet read-only loop. This pins
 * the invariant where it broke: the steering channels. A history notice that
 * rendered one way while trailing and another way one turn later
 * (`renderDerivedContextNotices`, 2026-10-04) rewrote served bytes on 22–28 % of
 * eval turns, and the quiet-loop test had an exception for exactly that turn.
 * `HistoryPrefixGuard` pins stored history, not the rendered request, so only a
 * test on the wire catches render-time drift.
 *
 * The scenario drives the real orchestrator through the channels that put text
 * into a request — derived-context history notices, run controls in the tail,
 * recovery retries, a discarded (repetition-cut) turn, todo bookkeeping — and
 * asserts each one actually fired, so the check cannot pass vacuously. The only
 * sanctioned movers are the trailing system run (the ephemeral tail) and side
 * calls (`tool_choice: "none"` branches, checked to extend the head as well).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AgentOrchestrator } from "./orchestrator.js";
import { makeTempDir } from "@mokun/core/test-support";
import type {
  ChatCompletionChunk,
  ProviderMessage
} from "../../provider/openai-compatible-gateway.js";
import {
  contentChunk,
  createLoopRecorder,
  finishChunk,
  toolCallChunk,
  type ScriptedRequest,
  type ScriptedToolCall
} from "../loop-scenarios/scripted-gateway.js";
import { longestCommonPrefixLength, renderRequestView } from "./prefix-reuse.js";
import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { executeBuiltinTool } from "../../tools/definitions/handlers/builtin-tool-executor.js";
import { webFetchPageFromContent } from "../../tools/web/web-fetch-result.js";
import { ProviderStreamError } from "../../provider/openai-error-mapping.js";
import { resetWireSupportEvidence } from "../../provider/wire-support-evidence.js";
import { getDialectDefinition } from "../dialect/dialect-registry.js";

const TOOL_NAMES = ["workspace_read", "workspace_create", "workspace_replace", "update_todo_list"];

/** The real builtin handlers, so post-write effects (ledger, auto-verify) run as in the product. */
function builtinTools(workspaceRoot: string) {
  const deps = {
    workspaceRoot,
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    }
  };
  // A name that is no builtin would silently drop out of the surface, and every
  // scripted call to it would run nothing.
  const unknown = TOOL_NAMES.filter(
    (name) => !BUILTIN_TOOLS.some((tool) => tool.function.name === name)
  );
  if (unknown.length > 0) throw new Error(`not builtin tools: ${unknown.join(", ")}`);
  return BUILTIN_TOOLS.filter((tool) => TOOL_NAMES.includes(tool.function.name)).map((tool) => ({
    name: tool.function.name,
    description: tool.function.description ?? "",
    parameters: tool.function.parameters as Record<string, unknown>,
    execute: (raw: string) =>
      executeBuiltinTool(deps, {
        id: "call",
        type: "function",
        function: { name: tool.function.name, arguments: raw }
      })
  }));
}

type Turn =
  | { calls: ScriptedToolCall[] }
  | { content: string }
  | { chunks: ChatCompletionChunk[] }
  /** Partial output, then a provider error mid-stream. */
  | { chunks: ChatCompletionChunk[]; failWith: Error };

/** Briefs of the warm side calls these scenarios drive: compaction bridge, loop-recovery analyst. */
const SIDE_CALL_BRIEFS = ["[CONTEXT BRIDGE TURN]", "You are a senior engineering lead reviewing"];

/**
 * A side call rides the live head without becoming history. Natively it carries
 * `tool_choice: "none"`; on the text transport there is no tool block to forbid,
 * so it is recognised by its brief (the last user message). A structured-mode
 * turn forbids native calls the same way but carries the envelope grammar.
 */
function isSideCall(request: ScriptedRequest): boolean {
  if (request.tool_choice === "none") return request.response_format === undefined;
  const last = request.messages.at(-1);
  const brief = last?.role === "user" ? String(last.content ?? "") : "";
  return SIDE_CALL_BRIEFS.some((prefix) => brief.startsWith(prefix));
}

/** Shaped like a compaction bridge: any other reply gives way to the mechanical seed. */
const SIDE_REPLY = "## Goal\n- Fix the parser.\n\n## Next Steps\n- Run the tests.";

/** Scripted model; once the script is spent it answers, so harness-added turns never throw. */
class CapturingGateway {
  readonly requests: ScriptedRequest[] = [];
  private index = 0;
  constructor(private readonly script: Turn[]) {}

  async *streamChatCompletion(request: ScriptedRequest): AsyncGenerator<ChatCompletionChunk> {
    this.requests.push(structuredClone(request));
    if (isSideCall(request)) {
      yield contentChunk(SIDE_REPLY);
      yield finishChunk("stop");
      return;
    }
    const turn = this.script[this.index++] ?? {
      content: "Done: the parser is fixed and verified."
    };
    if ("chunks" in turn) {
      yield* turn.chunks;
      if ("failWith" in turn) throw turn.failWith;
      return;
    }
    if ("content" in turn) {
      yield contentChunk(turn.content);
      yield finishChunk("stop");
      return;
    }
    for (const [i, call] of turn.calls.entries())
      yield toolCallChunk({ ...call, id: call.id ?? `call-${this.index}-${i}` }, i);
    yield finishChunk("tool_calls");
  }
}

/** Template-relevant request head: tools and every kwarg the server renders. */
function headView(request: ScriptedRequest, messages: ProviderMessage[]): string {
  const {
    messages: _messages,
    tools,
    max_tokens: _max,
    stream: _stream,
    stream_options: _so,
    ...rest
  } = request;
  void _messages;
  void _max;
  void _stream;
  void _so;
  const kwargs = JSON.stringify({
    chat_template_kwargs: rest.chat_template_kwargs,
    enable_thinking: rest.enable_thinking,
    reasoning_effort: rest.reasoning_effort
  });
  return renderRequestView({ messages, tools: tools as never, templateKwargs: kwargs });
}

interface ChainOptions {
  /** Main-request indices whose rewrite is a documented one-time cost (a compaction bridge). */
  sanctioned?: ReadonlySet<number>;
  /**
   * Overall request indices a structural rewrite (compaction) preceded. A side
   * call after one — the second bridge of one assemble — extends the rewritten
   * history, which no main request served.
   */
  rewrittenAt?: readonly number[];
}

/**
 * Every main request must extend the last one's served head, and every side
 * call the main request it follows. Returns how many main requests and which
 * side calls were checked.
 */
function assertPrefixChain(
  requests: ScriptedRequest[],
  options: ChainOptions = {}
): { main: number; side: ScriptedRequest[] } {
  const sanctioned = options.sanctioned ?? new Set<number>();
  const main = requests.filter((r) => !isSideCall(r));
  // A scripted call to a tool the chat does not offer runs nothing: the chain
  // would pass on a quieter loop than the scenario describes.
  const unoffered = main.findIndex((r) =>
    JSON.stringify(r.messages).includes("not available in this request snapshot")
  );
  if (unoffered >= 0)
    throw new Error(
      `request ${unoffered}: a scripted tool call named a tool the chat does not offer`
    );
  let checked = 0;
  for (let i = 1; i < main.length; i++) {
    if (sanctioned.has(i)) continue;
    const previous = main[i - 1]!;
    const next = main[i]!;
    const head = headView(previous, previous.messages);
    const nextFull = headView(next, next.messages);
    if (!nextFull.startsWith(head)) {
      let at = 0;
      while (at < head.length && head[at] === nextFull[at]) at += 1;
      throw new Error(
        `request ${i}: served head rewritten at byte ${at} of ${head.length}\n` +
          `  before: ${JSON.stringify(head.slice(Math.max(0, at - 80), at + 160))}\n` +
          `  after:  ${JSON.stringify(nextFull.slice(Math.max(0, at - 80), at + 160))}`
      );
    }
    checked += 1;
  }
  const sideChecked: ScriptedRequest[] = [];
  for (const side of requests.filter(isSideCall)) {
    const sideAt = requests.indexOf(side);
    const before = main.filter((r) => requests.indexOf(r) < sideAt).at(-1);
    if (!before) continue;
    const beforeAt = requests.indexOf(before);
    if ((options.rewrittenAt ?? []).some((at) => at > beforeAt && at <= sideAt)) continue;
    const head = headView(before, before.messages);
    const sideView = headView(side, side.messages);
    if (!sideView.startsWith(head)) {
      let at = 0;
      while (at < head.length && head[at] === sideView[at]) at += 1;
      throw new Error(
        `side call after request ${main.indexOf(before)} does not extend it (byte ${at} of ${head.length})\n` +
          `  before: ${JSON.stringify(head.slice(Math.max(0, at - 80), at + 160))}\n` +
          `  side:   ${JSON.stringify(sideView.slice(Math.max(0, at - 80), at + 160))}`
      );
    }
    sideChecked.push(side);
  }
  return { main: checked, side: sideChecked };
}

function reasoningChunk(text: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { reasoning_content: text } as never, finish_reason: null }]
  };
}

/** Small enough that sixteen 3 kB reads open a compaction bridge; tuned on the real policies. */
const LONG_RUN_PROMPT_BUDGET = 20_000;

const SPIRAL = `${"I will now write the parser module, then the tests, then run them all again. ".repeat(6)}\n\n`;

type CallTurn = (name: string, args: Record<string, unknown>) => Turn;
const nativeCall: CallTurn = (name, args) => ({ calls: [{ name, arguments: args }] });
/** The same call as Qwen3.6 writes it on the text transport. */
const inbandCall: CallTurn = (name, args) => ({
  content: getDialectDefinition("qwen_xml").renderToolCall(name, args, [])
});

/** The grammar-bound answer structured tool mode asks for. */
const structuredEnvelope = (tool: string, args: Record<string, unknown>): string =>
  JSON.stringify({
    reasoning: "Read the file first.",
    tool_calls: [{ tool, arguments: args }],
    final_message: null
  });

const MODEL_FOR_ROLE = async (role: string) => ({
  role,
  modelId: "qwen3.6-35b-a3b",
  source: "default" as const
});

async function parserWorkspace(prefix: string): Promise<string> {
  const workspaceRoot = await makeTempDir(prefix);
  await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
  await writeFile(
    path.join(workspaceRoot, "src", "parse.js"),
    "export function parse(s) {\n  return s.split(',');\n}\n"
  );
  return workspaceRoot;
}

function parserChat(
  workspaceRoot: string,
  gateway: CapturingGateway,
  systemPrompt: string,
  extra: Record<string, unknown> = {}
) {
  return new AgentOrchestrator({
    workspaceRoot,
    gateway: gateway as never,
    tools: builtinTools(workspaceRoot),
    systemPrompt,
    responseMode: "code",
    maxTurns: 12,
    finalQaGateMode: "off",
    modelForRole: MODEL_FOR_ROLE,
    ...extra
  } as never);
}

/**
 * The product path onto the text transport: an order-enforcing tool grammar
 * fuses `path` with its value, and the airlock records that evidence for the
 * serving identity, so every later chat on it starts in-band.
 */
async function learnOrderEnforcingGrammar(): Promise<void> {
  const workspaceRoot = await parserWorkspace("mokun-prefix-evidence-");
  const gateway = new CapturingGateway([
    { calls: [{ name: "workspace_read", arguments: '{"path src/parse.js": true}' }] }
  ]);
  await parserChat(workspaceRoot, gateway, "You are Mokun.").execute(
    "Read src/parse.js.",
    undefined,
    "main"
  );
  expect(gateway.requests[0]?.tools, "the evidence chat started native").toBeDefined();
  expect(
    gateway.requests.at(-1)?.tools,
    "the mangled key moved it to the text transport"
  ).toBeUndefined();
}

/**
 * Sixteen 3 kB reads under a small budget open a compaction bridge (`rules`
 * sizes the system prompt). Returns the main-request indices that follow a
 * structural rewrite (compaction bridge) — documented one-time costs — and the
 * overall request index of each rewrite.
 */
async function runLongRunScenario(
  call: CallTurn,
  rules = 200,
  extra: Record<string, unknown> = {}
): Promise<{
  requests: ScriptedRequest[];
  structuralAt: number[];
  rewrittenAt: number[];
}> {
  const workspaceRoot = await makeTempDir("mokun-prefix-long-run-");
  await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
  const names = Array.from({ length: 16 }, (_, i) => `mod${i}`);
  for (const name of names) {
    const body = Array.from(
      { length: 40 },
      (_, i) =>
        `export const ${name}_${i} = { id: ${i}, label: "${name}-${i}", weight: ${(i * 7) % 101} };`
    );
    await writeFile(path.join(workspaceRoot, "src", `${name}.js`), body.join("\n"));
  }
  const gateway = new CapturingGateway([
    ...names.map((name) => call("workspace_read", { path: `src/${name}.js` })),
    call("workspace_read", { path: "src/missing.js" }),
    call("workspace_read", { path: "src/missing.js" }),
    call("workspace_read", { path: "src/missing.js" }),
    call("workspace_create", { path: "src/omega.js", content: "export const omega = 1;\n" }),
    call("workspace_read", { path: "src/omega.js" }),
    call("workspace_read", { path: "src/mod2.js" }),
    call("workspace_read", { path: "src/mod3.js" }),
    call("workspace_read", { path: "src/mod4.js" })
  ]);
  const recorder = createLoopRecorder();
  const structuralAt: number[] = [];
  const rewrittenAt: number[] = [];
  const record = recorder.traceRecorder.record.bind(recorder.traceRecorder);
  (
    recorder.traceRecorder as { record: (event: { type: string; reason?: unknown }) => void }
  ).record = (event) => {
    const reason = event.type === "state_transition" ? String(event.reason ?? "") : "";
    if (reason.startsWith("context_removed:")) {
      const nextRequest = gateway.requests.filter((r) => !isSideCall(r)).length;
      structuralAt.push(nextRequest);
      rewrittenAt.push(gateway.requests.length);
    }
    record(event as never);
  };
  const orchestrator = new AgentOrchestrator({
    workspaceRoot,
    gateway: gateway as never,
    traceRecorder: recorder.traceRecorder,
    tools: builtinTools(workspaceRoot),
    systemPrompt: `You are Mokun.\n${"Rule. ".repeat(rules)}`,
    responseMode: "code",
    maxTurns: 30,
    finalQaGateMode: "off",
    getMaxPromptTokens: () => LONG_RUN_PROMPT_BUDGET,
    modelForRole: MODEL_FOR_ROLE,
    ...extra
  } as never);

  await orchestrator.execute(
    "Summarise what the modules in src/ export, then add src/omega.js.",
    undefined,
    "main"
  );
  expect(
    await readFile(path.join(workspaceRoot, "src", "omega.js"), "utf8"),
    "the write after the long reads landed"
  ).toContain("omega");
  return { requests: gateway.requests, structuralAt, rewrittenAt };
}

describe("request prefix stability across steering channels (KV inventory)", () => {
  it("keeps every served head a byte prefix of the next request", async () => {
    const workspaceRoot = await makeTempDir("mokun-prefix-inventory-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, "src", "parse.js"),
      "export function parse(s) {\n  return s.split(',');\n}\n"
    );
    await writeFile(
      path.join(workspaceRoot, "package.json"),
      JSON.stringify({ name: "fixture", type: "module" })
    );

    const gateway = new CapturingGateway([
      { calls: [{ name: "workspace_read", arguments: { path: "src/parse.js" } }] },
      {
        calls: [
          {
            name: "update_todo_list",
            arguments: {
              todos: [
                { id: "1", content: "Fix empty-field handling", status: "in_progress" },
                { id: "2", content: "Verify with a test", status: "pending" }
              ]
            }
          }
        ]
      },
      {
        calls: [
          {
            name: "workspace_replace",
            arguments: {
              path: "src/parse.js",
              old_string: "  return s.split(',');",
              new_string: "  return s === '' ? [] : s.split(',');"
            }
          }
        ]
      },
      // Failing call, then the same failing call again: failure + repetition steering.
      { calls: [{ name: "workspace_read", arguments: { path: "src/missing.js" } }] },
      { calls: [{ name: "workspace_read", arguments: { path: "src/missing.js" } }] },
      { calls: [{ name: "workspace_read", arguments: { path: "src/missing.js" } }] },
      // A reasoning spiral the stream detector cuts: discarded turn + recovery retry.
      {
        chunks: [
          reasoningChunk(SPIRAL),
          reasoningChunk(SPIRAL),
          reasoningChunk(SPIRAL),
          reasoningChunk(SPIRAL),
          finishChunk("stop")
        ]
      },
      {
        calls: [
          {
            name: "workspace_create",
            arguments: {
              path: "src/parse.test.js",
              content: "import { parse } from './parse.js';\nconsole.log(parse(''));\n"
            }
          }
        ]
      },
      {
        calls: [
          {
            name: "update_todo_list",
            arguments: {
              todos: [
                { id: "1", content: "Fix empty-field handling", status: "completed" },
                { id: "2", content: "Verify with a test", status: "completed" }
              ]
            }
          }
        ]
      }
    ]);

    const recorder = createLoopRecorder();
    const orchestrator = new AgentOrchestrator({
      workspaceRoot,
      gateway: gateway as never,
      traceRecorder: recorder.traceRecorder,
      tools: builtinTools(workspaceRoot),
      systemPrompt: `You are Mokun.\n${"Rule. ".repeat(200)}`,
      responseMode: "code",
      maxTurns: 30,
      finalQaGateMode: "proportional",
      modelForRole: async (role) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default" as const
      })
    });
    recorder.attach(orchestrator.eventEmitter);

    await orchestrator.execute(
      "Bug: parse('') returns [''] instead of an empty array, which crashes the importer. Please fix it.",
      undefined,
      "main"
    );

    const checked = assertPrefixChain(gateway.requests).main;

    // Not vacuous: the loop ran long enough, and every steering channel fired.
    expect(checked).toBeGreaterThanOrEqual(8);
    const trace = recorder.ofSource("trace");
    // The writes landed, and the write-ledger history notice was served and then
    // extended by a later request (render drift shows only one turn later).
    expect(await readFile(path.join(workspaceRoot, "src", "parse.js"), "utf8")).toContain(
      "s === '' ? [] : s.split(',')"
    );
    expect(await readFile(path.join(workspaceRoot, "src", "parse.test.js"), "utf8")).toContain(
      "parse('')"
    );
    const main = gateway.requests.filter((r) => !isSideCall(r));
    const ledgerAt = main.findIndex((r) =>
      JSON.stringify(r.messages).includes(
        "[WORKSPACE WRITE LEDGER] Saved changes this session: `src/parse.js` via workspace_replace"
      )
    );
    expect(ledgerAt, "the write-ledger notice was served").toBeGreaterThan(0);
    expect(ledgerAt, "a later request extended it").toBeLessThan(main.length - 1);
    expect(
      trace.some((e) => e.type === "run_control" && e.action === "render"),
      "a run control in the tail"
    ).toBe(true);
    expect(
      trace.some((e) => e.type === "recovery"),
      "a recovery retry"
    ).toBe(true);
    expect(
      trace.some((e) => e.type === "turn_discarded"),
      "a discarded turn"
    ).toBe(true);
  }, 60_000);

  it("keeps the chain through a message the user steered in mid-run", async () => {
    const workspaceRoot = await makeTempDir("mokun-prefix-steer-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, "src", "parse.js"),
      "export function parse(s) {\n  return s.split(',');\n}\n"
    );
    const pending: string[] = [];
    const thinkingCalls = (call: ScriptedToolCall, thought: string): Turn => ({
      chunks: [reasoningChunk(thought), toolCallChunk(call, 0), finishChunk("tool_calls")]
    });
    const gateway = new CapturingGateway([
      thinkingCalls(
        { id: "c1", name: "workspace_read", arguments: { path: "src/parse.js" } },
        "Read the parser first."
      ),
      thinkingCalls(
        {
          id: "c2",
          name: "workspace_replace",
          arguments: {
            path: "src/parse.js",
            old_string: "  return s.split(',');",
            new_string: "  return s === '' ? [] : s.split(',');"
          }
        },
        "Guard the empty string."
      ),
      thinkingCalls(
        { id: "c3", name: "workspace_read", arguments: { path: "src/parse.js" } },
        "Re-read to apply the steer."
      ),
      thinkingCalls(
        {
          id: "c4",
          name: "workspace_replace",
          arguments: { path: "src/parse.js", old_string: "s === ''", new_string: "s.trim() === ''" }
        },
        "Trim as the user asked."
      )
    ]);
    const orchestrator = new AgentOrchestrator({
      workspaceRoot,
      gateway: gateway as never,
      tools: builtinTools(workspaceRoot),
      systemPrompt: `You are Mokun.\n${"Rule. ".repeat(200)}`,
      responseMode: "code",
      maxTurns: 12,
      finalQaGateMode: "off",
      modelForRole: async (role: string) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default" as const
      }),
      takeSteerMessages: () => pending.splice(0)
    } as never);
    let turns = 0;
    orchestrator.eventEmitter.on((event) => {
      if (event.type === "turn_started" && ++turns === 2)
        pending.push("Also treat whitespace-only input as empty.");
    });

    await orchestrator.execute(
      "Bug: parse('') returns [''] instead of []. Please fix it.",
      undefined,
      "main"
    );

    const main = gateway.requests.filter((r) => !isSideCall(r));
    const steerAt = main.findIndex((r) =>
      r.messages.some(
        (m) => m.role === "user" && m.content === "Also treat whitespace-only input as empty."
      )
    );
    expect(steerAt, "the steer reached a request").toBeGreaterThan(0);
    expect(main.length, "the run continued after the steer").toBeGreaterThan(steerAt + 1);
    expect(
      await readFile(path.join(workspaceRoot, "src", "parse.js"), "utf8"),
      "both writes landed"
    ).toContain("s.trim() === '' ? []");
    expect(assertPrefixChain(gateway.requests).main).toBeGreaterThanOrEqual(steerAt + 1);
  }, 60_000);

  it("keeps the chain through a model output the provider refused mid-stream", async () => {
    const workspaceRoot = await makeTempDir("mokun-prefix-rejected-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    await writeFile(
      path.join(workspaceRoot, "src", "parse.js"),
      "export function parse(s) {\n  return s.split(',');\n}\n"
    );
    const fix = {
      path: "src/parse.js",
      old_string: "  return s.split(',');",
      new_string: "  return s === '' ? [] : s.split(',');"
    };
    const gateway = new CapturingGateway([
      { calls: [{ name: "workspace_read", arguments: { path: "src/parse.js" } }] },
      // The call header and part of its arguments streamed, then the server
      // refused the model's output (a repeated parameter).
      {
        chunks: [
          toolCallChunk(
            { id: "partial", name: "workspace_replace", arguments: '{"path":"src/parse.js"' },
            0
          )
        ],
        failWith: new ProviderStreamError(
          "model repeated tool parameter path in a call of workspace_replace",
          {
            code: "invalid_model_output",
            type: "server_error"
          }
        )
      },
      { calls: [{ name: "workspace_replace", arguments: fix }] }
    ]);
    const recorder = createLoopRecorder();
    const orchestrator = new AgentOrchestrator({
      workspaceRoot,
      gateway: gateway as never,
      traceRecorder: recorder.traceRecorder,
      tools: builtinTools(workspaceRoot),
      systemPrompt: `You are Mokun.\n${"Rule. ".repeat(200)}`,
      responseMode: "code",
      maxTurns: 12,
      finalQaGateMode: "off",
      modelForRole: async (role: string) => ({
        role,
        modelId: "qwen3.6-35b-a3b",
        source: "default" as const
      })
    } as never);
    recorder.attach(orchestrator.eventEmitter);

    await orchestrator.execute(
      "Bug: parse('') returns [''] instead of []. Please fix it.",
      undefined,
      "main"
    );

    const trace = recorder.ofSource("trace");
    expect(
      trace.some(
        (e) =>
          e.type === "recovery" &&
          (e.event as { budgetKey?: string }).budgetKey === "malformed_tool_json"
      ),
      "the refusal was re-asked on the malformed-call budget"
    ).toBe(true);
    expect(
      trace.some((e) => e.type === "turn_discarded" && e.code === "malformed_tool_json"),
      "the partial turn was discarded"
    ).toBe(true);
    expect(
      await readFile(path.join(workspaceRoot, "src", "parse.js"), "utf8"),
      "the re-asked write landed"
    ).toContain(fix.new_string);
    expect(assertPrefixChain(gateway.requests).main).toBeGreaterThanOrEqual(3);
  }, 60_000);

  it("keeps a long run's chain with compaction as the only history rewrite", async () => {
    const { requests, structuralAt, rewrittenAt } = await runLongRunScenario(nativeCall);
    assertPrefixChain(requests, { sanctioned: new Set(structuralAt), rewrittenAt });
  }, 60_000);

  /** `reasoning_effort` is template input: a bridge without it renders another head. */
  it("sends the session's reasoning effort with the compaction bridge", async () => {
    // A longer system prompt makes compaction write model bridges first.
    const { requests, structuralAt, rewrittenAt } = await runLongRunScenario(nativeCall, 900, {
      reasoning_effort: "xhigh"
    });
    const chain = assertPrefixChain(requests, { sanctioned: new Set(structuralAt), rewrittenAt });
    const bridges = chain.side.filter((r) =>
      String(r.messages.at(-1)?.content ?? "").startsWith("[CONTEXT BRIDGE TURN]")
    );
    expect(bridges.length, "a bridge was checked against the live head").toBeGreaterThan(0);
    expect(bridges.map((r) => r.reasoning_effort)).toEqual(bridges.map(() => "xhigh"));
  }, 60_000);

  /**
   * A family whose native tool channel skips the text rung reaches the structured
   * rung from native calls. The wire `tools` open the prompt, so they stay
   * byte-identical; `tool_choice: "none"` forbids their use and the grammar
   * carries the call.
   */
  it("escalates to structured output on the same native tool block", async () => {
    const workspaceRoot = await parserWorkspace("mokun-prefix-structured-native-");
    const malformed: Turn = { calls: [{ name: "workspace_read", arguments: "not json {{{" }] };
    const gateway = new CapturingGateway([
      nativeCall("workspace_read", { path: "src/parse.js" }),
      malformed,
      malformed,
      malformed,
      { content: structuredEnvelope("workspace_read", { path: "src/parse.js" }) },
      { content: structuredEnvelope("workspace_read", { path: "src/parse.js" }) }
    ]);
    await parserChat(workspaceRoot, gateway, `You are Mokun.\n${"Rule. ".repeat(200)}`, {
      modelForRole: async (role: string) => ({ role, modelId: "gpt-5.1", source: "default" })
    }).execute("Bug: parse('') returns [''] instead of []. Please fix it.", undefined, "main");

    const main = gateway.requests.filter((r) => !isSideCall(r));
    const structuredAt = main.findIndex((r) => r.response_format !== undefined);
    expect(structuredAt, "the ladder reached the structured rung").toBeGreaterThan(0);
    for (const request of main.slice(0, structuredAt))
      expect(request.tools, "native until escalation").toBeDefined();
    for (const request of main.slice(structuredAt)) {
      expect(JSON.stringify(request.tools), "the tool block is unchanged").toBe(
        JSON.stringify(main[0]!.tools)
      );
      expect(request.tool_choice, "native use is forbidden").toBe("none");
    }
    expect(JSON.stringify(main[structuredAt]!.messages)).toContain("[STRUCTURED TOOL MODE]");
    expect(JSON.stringify(main[structuredAt + 1]!.messages), "the envelope call ran").toContain(
      "1: export function parse(s)"
    );
    expect(assertPrefixChain(gateway.requests).main).toBeGreaterThanOrEqual(structuredAt + 1);
  }, 60_000);

  /**
   * In the text transport the rendered catalog is the tool block. Placed after
   * the chat's system prompt (which ends with per-chat content) it left new
   * chats only a short head in common: every new chat after a mangled key was a
   * full cold prefill (Splash, 2026-10-06: `cached 0` of ~22k tokens).
   */
  describe("on the text transport (in-band catalog)", () => {
    beforeEach(() => resetWireSupportEvidence());
    afterEach(() => resetWireSupportEvidence());

    it("leads every new chat with the same catalog bytes and keeps each chat append-only", async () => {
      await learnOrderEnforcingGrammar();
      const runChat = async (systemPrompt: string): Promise<ScriptedRequest[]> => {
        const workspaceRoot = await parserWorkspace("mokun-prefix-inband-");
        const gateway = new CapturingGateway([
          inbandCall("workspace_read", { path: "src/parse.js" }),
          inbandCall("update_todo_list", {
            todos: [{ id: "1", content: "Return [] for empty input", status: "in_progress" }]
          }),
          inbandCall("workspace_read", { path: "src/parse.js" })
        ]);
        await parserChat(workspaceRoot, gateway, systemPrompt).execute(
          "Bug: parse('') returns [''] instead of []. Please fix it.",
          undefined,
          "main"
        );
        return gateway.requests;
      };
      // Two chats whose system prompts differ early (the workspace summary).
      const promptA = `You are Mokun.\nWorkspace: /projects/alpha (12 files)\n${"Rule. ".repeat(200)}`;
      const promptB = `You are Mokun.\nWorkspace: /projects/beta (3 files)\n${"Rule. ".repeat(200)}`;
      const chatA = await runChat(promptA);
      const chatB = await runChat(promptB);

      for (const request of [...chatA, ...chatB])
        expect(request.tools, "no native tool block").toBeUndefined();
      // The in-band calls ran: their results come back as text the next turn.
      expect(JSON.stringify(chatA[1]!.messages), "the in-band read ran").toContain(
        "1: export function parse(s)"
      );
      const firstA = headView(chatA[0]!, chatA[0]!.messages);
      const firstB = headView(chatB[0]!, chatB[0]!.messages);
      const systemPromptAt = firstA.indexOf(promptA);
      expect(systemPromptAt, "the chat's system prompt is served").toBeGreaterThan(0);
      const catalogHead = firstA.slice(0, systemPromptAt);
      expect(catalogHead, "the catalog precedes the system prompt").toContain("## Available tools");
      for (const name of ["workspace_read", "update_todo_list"])
        expect(catalogHead).toContain(`### ${name}`);
      // (a) A new chat starts with the previous chat's bytes through the whole catalog.
      expect(longestCommonPrefixLength(firstA, firstB)).toBeGreaterThanOrEqual(systemPromptAt);
      // (b) Within a chat, every request is a byte prefix of the next through the tool turns.
      expect(assertPrefixChain(chatA).main).toBeGreaterThanOrEqual(3);
      expect(assertPrefixChain(chatB).main).toBeGreaterThanOrEqual(3);
    }, 60_000);

    it("keeps the compaction bridge on the live in-band head", async () => {
      await learnOrderEnforcingGrammar();
      // A longer system prompt puts prompt pressure over the budget, so compaction writes model bridges.
      const { requests, structuralAt, rewrittenAt } = await runLongRunScenario(inbandCall, 900);
      for (const request of requests) expect(request.tools, "no native tool block").toBeUndefined();
      const chain = assertPrefixChain(requests, { sanctioned: new Set(structuralAt), rewrittenAt });
      // The bridge append-turn extended the in-band head it followed (catalog first).
      const isBridge = (r: ScriptedRequest) =>
        String(r.messages.at(-1)?.content ?? "").startsWith("[CONTEXT BRIDGE TURN]");
      expect(chain.side.some(isBridge), "a bridge was checked against the live head").toBe(true);
    }, 60_000);

    /**
     * The last rung of the malformed-call ladder grammar-constrains the answer.
     * It must not move the tool block or re-encode the history: a rewritten head
     * re-prefilled the whole conversation (Splash: `cached 0` of ~19k tokens).
     */
    it("escalates to structured output on the same in-band head", async () => {
      await learnOrderEnforcingGrammar();
      const workspaceRoot = await parserWorkspace("mokun-prefix-structured-inband-");
      const repeatedParameter =
        "<tool_call>\n<function=workspace_read>\n<parameter=path>\nsrc/parse.js\n</parameter>\n<parameter=view>\nfull\n</parameter>\n<parameter=view>\nskeleton\n</parameter>\n</function>\n</tool_call>";
      const gateway = new CapturingGateway([
        inbandCall("workspace_read", { path: "src/parse.js" }),
        { content: repeatedParameter },
        { content: repeatedParameter },
        { content: repeatedParameter },
        { content: structuredEnvelope("workspace_read", { path: "src/parse.js" }) },
        { content: structuredEnvelope("workspace_read", { path: "src/parse.js" }) }
      ]);
      await parserChat(workspaceRoot, gateway, `You are Mokun.\n${"Rule. ".repeat(200)}`).execute(
        "Bug: parse('') returns [''] instead of []. Please fix it.",
        undefined,
        "main"
      );

      const main = gateway.requests.filter((r) => !isSideCall(r));
      const structuredAt = main.findIndex((r) => r.response_format !== undefined);
      expect(structuredAt, "the ladder reached the structured rung").toBeGreaterThan(0);
      for (const request of main.slice(structuredAt)) {
        expect(request.tools, "no native tool block").toBeUndefined();
        expect(request.response_format, "every structured request is grammar-bound").toBeDefined();
      }
      const first = headView(main[0]!, main[0]!.messages);
      const escalated = headView(main[structuredAt]!, main[structuredAt]!.messages);
      expect(escalated, "the catalog still leads the prompt").toContain("## Available tools");
      expect(escalated.startsWith(first.slice(0, first.indexOf("Rule. ")))).toBe(true);
      expect(JSON.stringify(main[structuredAt]!.messages)).toContain("[STRUCTURED TOOL MODE]");
      // The envelope's call ran: its result comes back the next turn.
      expect(JSON.stringify(main[structuredAt + 1]!.messages), "the envelope call ran").toContain(
        "1: export function parse(s)"
      );
      expect(assertPrefixChain(gateway.requests).main).toBeGreaterThanOrEqual(structuredAt + 1);
    }, 60_000);

    it("serves /compact's bridge on the head the live in-band request cached", async () => {
      await learnOrderEnforcingGrammar();
      const workspaceRoot = await parserWorkspace("mokun-prefix-usercompact-");
      const gateway = new CapturingGateway(
        Array.from({ length: 8 }, () => inbandCall("workspace_read", { path: "src/parse.js" }))
      );
      const orchestrator = parserChat(
        workspaceRoot,
        gateway,
        `You are Mokun.\n${"Rule. ".repeat(50)}`
      );
      await orchestrator.execute("Please read src/parse.js several times.", undefined, "main");

      const outcome = await orchestrator.compactHistoryForUser();

      expect(outcome.bridgeSource, "the bridge was a model append-turn").toBe("append-turn");
      const main = gateway.requests.filter((r) => !isSideCall(r));
      const bridge = gateway.requests.at(-1)!;
      expect(isSideCall(bridge)).toBe(true);
      expect(bridge.tools, "no native tool block").toBeUndefined();
      const live = headView(main.at(-1)!, main.at(-1)!.messages);
      expect(live, "the live head leads with the catalog").toContain("## Available tools");
      expect(headView(bridge, bridge.messages).startsWith(live)).toBe(true);
    }, 60_000);
  });
});
