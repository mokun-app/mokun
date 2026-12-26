import type { ChatCompletionChunk } from "../provider/openai-compatible-gateway.js";
import { StreamAccumulator } from "./dialect/stream-accumulator.js";
import { countTokens } from "../utils/tokenizer.js";
import { StreamHandler } from "./orchestrator/stream-handler.js";
import { AgentEventEmitter } from "./events.js";

/**
 * How far an answer may outgrow its caller's allowance. The thinking surcharge is
 * room to reason, not to write: an answer keeps at most the room it had beside a
 * 2_048-token surcharge.
 * @provenance design
 */
const WARM_SIDE_CALL_ANSWER_SLACK_TOKENS = 2_048;

/**
 * Read a side call's reply into `acc`. False when it was cut, and the text is no
 * whole answer: a loop the live turn's repetition detectors see, or an answer
 * past its allowance — a loop of near-identical sentences passes the detectors
 * and would run to the token ceiling.
 */
export async function readSideCallReply(
  chunks: AsyncIterable<ChatCompletionChunk>,
  acc: StreamAccumulator,
  replyTokens: number | undefined
): Promise<boolean> {
  const watch = new StreamHandler("side-call", new AgentEventEmitter(), acc);
  const ceiling =
    replyTokens === undefined ? Infinity : replyTokens + WARM_SIDE_CALL_ANSWER_SLACK_TOKENS;
  let answerTokens = 0;
  for await (const chunk of chunks) {
    if (watch.processChunk(chunk)) return false;
    answerTokens += countTokens(chunk.choices[0]?.delta?.content ?? "");
    // Thinking written into the content channel is bounded by `max_tokens` alone.
    if (answerTokens > ceiling && !/<\/?think/i.test(acc.content)) return false;
  }
  return true;
}
