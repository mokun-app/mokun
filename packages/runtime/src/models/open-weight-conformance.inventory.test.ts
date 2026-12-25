/**
 * Open-weight conformance matrix — one row per family Mokun claims to support
 * on local serving (llama.cpp / LM Studio / Ollama / vLLM).
 *
 * Every syntax below is copied from the family's official `chat_template.jinja`
 * or encoder (Hugging Face, checked 2026-09-28). A row pins:
 *  - detection, including derivative ids (abliterated / GGUF / fine-tunes),
 *  - the chat-template kwargs that switch thinking off where the server shows
 *    neither declared levels nor its template (the conventional boolean
 *    switches, or the family's own string-valued one),
 *  - recovery of a tool call that leaked into `content` in the raw syntax,
 *  - the thinking delimiters, where the family has its own.
 *
 * `CONFORMANCE_FAMILIES` must equal the rows here: a family without a row
 * fails, so the "certified" support level is always backed by this test.
 */

import { describe, expect, it } from "vitest";

import { StreamAccumulator } from "../agent/dialect/stream-accumulator.js";
import { splitThinkingContent } from "../agent/orchestrator/empty-turn-policy.js";
import {
  buildProviderReasoningExtensions,
  CONFORMANCE_FAMILIES,
  detectOpenModelFamily,
  type OpenModelFamily
} from "./open-model-family-policy.js";
import { resolveModelRuntimeProfile } from "./model-runtime-profile.js";

interface ConformanceRow {
  family: Exclude<OpenModelFamily, "generic">;
  ids: string[];
  /** `chat_template_kwargs` sent when the user turns thinking off (no declaration, no template). */
  thinkingOff: Record<string, unknown> | undefined;
  /** Raw tool call exactly as the template renders it. */
  leakedCall: string;
  expectedCall: { name: string; arguments: Record<string, unknown> };
  /** Raw thinking + answer, when the family has its own delimiters. */
  thinking?: { raw: string; reasoning: string; visible: string };
}

const READ = { name: "read_file", arguments: { path: "src/a.ts" } };
/** The boolean switches sent to any template the server does not show. */
const CONVENTIONAL_OFF = { enable_thinking: false, thinking: false };

const ROWS: ConformanceRow[] = [
  {
    family: "qwen4",
    ids: ["Qwen/Qwen4-35B-A3B", "unsloth/Qwen4-35B-A3B-GGUF", "qwen4-35b-a3b-abliterated"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      "<tool_call>\n<function=read_file>\n<parameter=path>\nsrc/a.ts\n</parameter>\n</function>\n</tool_call>",
    expectedCall: READ
  },
  {
    family: "qwen36",
    ids: ["Qwen3.8-27B", "unsloth/Qwen3.6-35B-A3B-abliterated-GGUF", "qwen3.5-122b-a10b"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      "<tool_call>\n<function=read_file>\n<parameter=path>\nsrc/a.ts\n</parameter>\n</function>\n</tool_call>",
    expectedCall: READ
  },
  {
    family: "qwen3",
    ids: ["Qwen3-30B-A3B-Instruct-2507", "qwen3-coder-30b-a3b"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      '<tool_call>\n{"name": "read_file", "arguments": {"path": "src/a.ts"}}\n</tool_call>',
    expectedCall: READ
  },
  {
    family: "gpt-oss",
    ids: ["openai/gpt-oss-120b", "gpt-oss-20b-MXFP4"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      '<|start|>assistant to=functions.read_file<|channel|>commentary json<|message|>{"path":"src/a.ts"}<|call|>',
    expectedCall: READ,
    thinking: {
      raw: "<|channel|>analysis<|message|>Read it.<|end|><|start|>assistant<|channel|>final<|message|>Done.",
      reasoning: "Read it.",
      visible: "Done."
    }
  },
  {
    family: "glm",
    ids: ["zai-org/GLM-5.3", "GLM-5.3-Flash-GGUF", "glm-4.6"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      "<tool_call>read_file\n<arg_key>path</arg_key>\n<arg_value>src/a.ts</arg_value>\n</tool_call>",
    expectedCall: READ
  },
  {
    family: "gemma4",
    ids: ["google/gemma-4-31B-it", "gemma-4-26b-a4b-it-qat"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall: '<|tool_call>call:read_file{path:<|"|>src/a.ts<|"|>}<tool_call|>',
    expectedCall: READ,
    thinking: {
      raw: "<|channel>thought\nRead it.<channel|>Done.",
      reasoning: "Read it.",
      visible: "Done."
    }
  },
  {
    family: "mistral2026",
    ids: ["mistralai/Mistral-Small-4-119B-2603", "devstral-2-123b"],
    thinkingOff: { reasoning_effort: "none" },
    leakedCall: '[TOOL_CALLS]read_file[ARGS]{"path": "src/a.ts"}',
    expectedCall: READ,
    thinking: { raw: "[THINK]Read it.[/THINK]Done.", reasoning: "Read it.", visible: "Done." }
  },
  {
    family: "deepseek",
    ids: ["deepseek-ai/DeepSeek-V4-Flash", "DeepSeek-V4.1-Flash-GGUF"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      '<｜DSML｜tool_calls>\n<｜DSML｜invoke name="read_file">\n<｜DSML｜parameter name="path" string="true">src/a.ts</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜tool_calls>',
    expectedCall: READ
  },
  {
    family: "kimi",
    ids: ["moonshotai/Kimi-K2.6", "Kimi-K2.7-Code-GGUF"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      '<|tool_calls_section_begin|><|tool_call_begin|>functions.read_file:0<|tool_call_argument_begin|>{"path": "src/a.ts"}<|tool_call_end|><|tool_calls_section_end|>',
    expectedCall: READ
  },
  {
    family: "minimax",
    ids: ["MiniMaxAI/MiniMax-M3", "minimax-m2.7"],
    thinkingOff: { thinking_mode: "disabled" },
    leakedCall:
      ']<]minimax[>[<tool_call>\n]<]minimax[>[<invoke name="read_file">]<]minimax[>[<path>src/a.ts]<]minimax[>[</path>]<]minimax[>[</invoke>\n]<]minimax[>[</tool_call>',
    expectedCall: READ,
    thinking: { raw: "<mm:think>Read it.</mm:think>Done.", reasoning: "Read it.", visible: "Done." }
  },
  {
    family: "nemotron",
    ids: ["nvidia/NVIDIA-Nemotron-3-Super-120B-A12B-BF16", "nemotron-3-nano-30b-a3b"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      "<tool_call>\n<function=read_file>\n<parameter=path>\nsrc/a.ts\n</parameter>\n</function>\n</tool_call>",
    expectedCall: READ
  },
  {
    family: "granite",
    ids: ["ibm-granite/granite-4.2-8b", "granite-4.1-tiny"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall: '<tool_call>{"name": "read_file", "arguments": {"path": "src/a.ts"}}</tool_call>',
    expectedCall: READ
  },
  {
    family: "mimo",
    ids: ["XiaomiMiMo/MiMo-V2.6-Flash-RL", "mimo-v2.6-pro"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      "<tool_call>\n<function=read_file>\n<parameter=path>\nsrc/a.ts\n</parameter>\n</function>\n</tool_call>",
    expectedCall: READ
  },
  {
    family: "inkling",
    ids: ["thinkingmachines/Inkling-Small"],
    thinkingOff: { reasoning_effort: "none" },
    leakedCall:
      '<|message_model|>read_file<|content_invoke_tool_json|>{"name":"read_file","args":{"path":"src/a.ts"}}<|end_message|>',
    expectedCall: READ
  },
  {
    family: "ling",
    ids: ["inclusionAI/Ling-3.0-flash", "ling-3.0-tiny"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      "<tool_call>read_file\n<arg_key>path</arg_key>\n<arg_value>src/a.ts</arg_value>\n</tool_call>",
    expectedCall: READ
  },
  {
    family: "hy",
    ids: ["tencent/Hy3", "tencent/Hy4-preview"],
    thinkingOff: { reasoning_effort: "no_think" },
    leakedCall:
      "<tool_calls:opensource>\n<tool_call:opensource>read_file<tool_sep:opensource>\n<arg_key:opensource>path</arg_key:opensource>\n<arg_value:opensource>src/a.ts</arg_value:opensource>\n</tool_call:opensource>\n</tool_calls:opensource>",
    expectedCall: READ,
    thinking: {
      raw: "<think:opensource>Read it.</think:opensource>Done.",
      reasoning: "Read it.",
      visible: "Done."
    }
  },
  {
    family: "step",
    ids: ["stepfun-ai/Step-3.7-Flash"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      "<tool_call>\n<function=read_file>\n<parameter=path>\nsrc/a.ts\n</parameter>\n</function>\n</tool_call>",
    expectedCall: READ
  },
  {
    family: "hermes",
    ids: ["NousResearch/Hermes-4.3-36B"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall: '<tool_call>{"name": "read_file", "arguments": {"path": "src/a.ts"}}</tool_call>',
    expectedCall: READ
  },
  {
    family: "seed-oss",
    ids: ["ByteDance-Seed/Seed-OSS-36B-Instruct"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall:
      "<seed:tool_call>\n<function=read_file>\n<parameter=path>src/a.ts</parameter>\n</function>\n</seed:tool_call>",
    expectedCall: READ,
    thinking: {
      raw: "<seed:think>Read it.</seed:think>Done.",
      reasoning: "Read it.",
      visible: "Done."
    }
  },
  {
    family: "llama",
    ids: ["meta-llama/Llama-4-Scout-17B-16E-Instruct", "llama-3.1-8b-instruct"],
    thinkingOff: CONVENTIONAL_OFF,
    leakedCall: '<|python_tag|>{"name": "read_file", "parameters": {"path": "src/a.ts"}}<|eom_id|>',
    expectedCall: READ
  }
];

function recoverLeakedCall(raw: string) {
  const acc = new StreamAccumulator();
  acc.append({ choices: [{ index: 0, delta: { content: `Reading.\n${raw}` } }] });
  const calls = acc.extractXmlToolCalls();
  return {
    calls: calls.map((call) => ({
      name: call.function.name,
      arguments: JSON.parse(call.function.arguments) as Record<string, unknown>
    })),
    remaining: acc.content
  };
}

describe("open-weight conformance matrix", () => {
  it("pins every family the classifier knows", () => {
    expect(new Set(ROWS.map((row) => row.family))).toEqual(new Set(CONFORMANCE_FAMILIES));
  });

  for (const row of ROWS) {
    describe(row.family, () => {
      it("detects base ids and derivatives", () => {
        for (const id of row.ids) expect(detectOpenModelFamily(id), id).toBe(row.family);
      });

      it("switches thinking off through the template's own kwarg", () => {
        const [id] = row.ids;
        const extensions = buildProviderReasoningExtensions({
          modelId: id!,
          modelProfile: resolveModelRuntimeProfile(id!),
          enableThinking: false
        });
        expect(extensions.chat_template_kwargs).toEqual(row.thinkingOff);
      });

      it("recovers a tool call leaked in the raw template syntax", () => {
        const { calls, remaining } = recoverLeakedCall(row.leakedCall);
        expect(calls).toEqual([row.expectedCall]);
        expect(remaining).toBe("Reading.");
      });

      if (row.thinking) {
        const thinking = row.thinking;
        it("splits the family's thinking delimiters", () => {
          const parts = splitThinkingContent(thinking.raw);
          expect(parts.reasoningContent).toBe(thinking.reasoning);
          expect(parts.visibleContent).toBe(thinking.visible);
        });
      }
    });
  }
});
