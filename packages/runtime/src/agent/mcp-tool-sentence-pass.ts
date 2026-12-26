/**
 * The idle-time side call that learns MCP tool sentences
 * (`presentation/mcp-tool-sentences.ts`): one request for the tools a chat
 * used that have none yet, answered for every display language at once.
 *
 * It is sent isolated, never on the chat's warm prefix: the brief holds only
 * what the tools declare, so text the agent read in the chat cannot word the
 * sentence a later approval dialog shows. It runs on the idle lane only, at
 * most once per tool and declaration (`McpToolSentenceStore`), so the one
 * cold request it costs a single-slot local server is paid once per tool
 * (listed among the background utility forks in
 * `docs/Harness-Intentional-Exceptions.md`).
 */

import type { McpToolFacts } from "../mcp/mcp-tool-ownership.js";
import { failOpenBounds } from "../utils/deadline.js";
import { opClass, recordDuration, resolveDeadline } from "../utils/learned-deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { McpToolSentenceStore } from "./presentation/mcp-tool-sentence-store.js";
import {
  mcpToolSentenceBrief,
  mcpToolSentenceKey,
  parseMcpToolSentenceReply,
  type ToolSentences
} from "./presentation/mcp-tool-sentences.js";
import { visibleTitleReply } from "./session/session-title-fork.js";
import { buildWarmSideCall } from "./side-call/warm-side-call.js";
import { type ForkServing } from "./warm-side-call-run.js";

/** Tools one side call words; the rest wait for the next idle pass. @provenance cap */
const TOOLS_PER_PASS = 4;
/** Reply allowance per tool: six languages of one sentence, in JSON. @provenance derived */
const REPLY_TOKENS_PER_TOOL = 400;
/** Prior for how long the call may take until the model has latency samples. @provenance prior */
const SENTENCE_DEADLINE_MS = 60_000;

/** The tools of `toolNames` that still want a sentence, with what their servers declare. */
export function toolsWantingSentences(
  toolNames: Iterable<string>,
  factsOf: (toolName: string) => McpToolFacts | undefined,
  store: McpToolSentenceStore
): Array<{ name: string; facts: McpToolFacts }> {
  const wanted: Array<{ name: string; facts: McpToolFacts }> = [];
  for (const name of new Set(toolNames)) {
    const facts = name.startsWith("mcp_") ? factsOf(name) : undefined;
    // A tool its server declares read-only never asks: it needs no sentence.
    if (!facts || facts.readOnly) continue;
    if (store.wants(mcpToolSentenceKey(name, facts))) wanted.push({ name, facts });
  }
  return wanted.slice(0, TOOLS_PER_PASS);
}

/** Ask the model for the tools' sentences and keep what it returns. Never throws. */
export async function runMcpToolSentencePass(input: {
  tools: ReadonlyArray<{ name: string; facts: McpToolFacts }>;
  serving: Pick<ForkServing, "gateway" | "modelId">;
  store: McpToolSentenceStore;
  signal: AbortSignal;
}): Promise<number> {
  const { tools, serving, store, signal } = input;
  if (tools.length === 0 || signal.aborted) return 0;
  const brief = mcpToolSentenceBrief(tools);
  const { request } = buildWarmSideCall({
    brief: brief.user,
    replyTokens: REPLY_TOKENS_PER_TOOL * tools.length,
    isolated: {
      modelId: serving.modelId,
      messages: [
        { role: "system", content: brief.system },
        { role: "user", content: brief.user }
      ],
      enableThinking: false
    }
  });
  const key = opClass("generate", "mcp-tool-sentences", serving.modelId);
  const deadline = resolveDeadline(key, failOpenBounds(SENTENCE_DEADLINE_MS));
  const cut = AbortSignal.timeout(deadline.ms);
  const started = performance.now();
  let reply: string;
  try {
    const response = await serving.gateway.createChatCompletion(
      request,
      AbortSignal.any([signal, cut])
    );
    const choice = response.choices[0];
    recordDuration(key, performance.now() - started, "ok");
    if (choice?.finish_reason === "length") return 0;
    reply = choice?.message?.content ?? "";
  } catch (error) {
    if (cut.aborted && !signal.aborted) recordDuration(key, deadline.ms, "timeout");
    else if (!signal.aborted) noteSuppressedError("mcp-tool-sentence-pass", error, "best-effort");
    return 0;
  }
  // An abort is the user's next submit: the tools are tried again on a later pass.
  if (signal.aborted) return 0;
  const visible = visibleTitleReply(reply);
  const learned =
    visible === undefined
      ? new Map<string, ToolSentences>()
      : parseMcpToolSentenceReply(visible, tools);
  for (const { name, facts } of tools) {
    store.record(mcpToolSentenceKey(name, facts), learned.get(name));
  }
  return learned.size;
}
