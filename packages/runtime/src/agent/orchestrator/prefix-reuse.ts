/**
 * Prefix-reuse metric.
 *
 * Approximation of the wire: render tools + ChatML-ish
 * messages, then measure the longest common prefix between two consecutive
 * request views. Absolute token counts are approximate; the *divergence
 * position* is exact because both sides use the same renderer — which is what
 * a regression test needs.
 */

import { createHash } from "node:crypto";

import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import { serializeToolSpecs } from "../../tools/wire-tool-specs.js";
import { wireSnapshot } from "./prefix-stability-log.js";
import type { PrefixTurnClass } from "../turn/run/turn-phase.js";

export interface RequestView {
  messages: ProviderMessage[];
  tools?: ProviderToolDefinition[] | undefined;
  /** Serialized template kwargs / thinking flag — part of the cacheable head. */
  templateKwargs?: string | undefined;
}

export interface PrefixReuseResult {
  previousRender: string;
  nextRender: string;
  commonPrefixBytes: number;
  /** `100 * common / next.length` (0 when next is empty). */
  reusePercent: number;
  turnClass: PrefixTurnClass;
}

function contentString(content: ProviderMessage["content"]): string {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part.type === "text"
          ? part.text
          : `[image_url:${createHash("sha1").update(part.image_url.url).digest("hex")}]`
      )
      .join("");
  }
  return JSON.stringify(content);
}

/** ChatML-ish message render over every field `wireSnapshot` pins. */
export function renderMessage(message: ProviderMessage): string {
  const wire = wireSnapshot(message);
  let out = `<|im_start|>${message.role}\n${contentString(message.content)}`;
  if (wire.toolCalls) out += `\nTOOLCALLS:${JSON.stringify(wire.toolCalls)}`;
  if (wire.toolCallId) out += `\nTCID:${JSON.stringify(wire.toolCallId)}`;
  if (wire.name) out += `\nNAME:${JSON.stringify(wire.name)}`;
  if (wire.reasoning) out += `\nREASONING:${JSON.stringify(wire.reasoning)}`;
  return `${out}<|im_end|>\n`;
}

export function renderRequestView(view: RequestView): string {
  const toolsBlock = view.tools ? serializeToolSpecs(view.tools) : "";
  const kwargs = view.templateKwargs ?? "";
  return `${kwargs}\n${toolsBlock}\n` + view.messages.map(renderMessage).join("");
}

export function longestCommonPrefixLength(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

/**
 * A view is rendered once and read twice: as `next` of one turn, then as the
 * `previous` head of the following one. Views are built once and not edited.
 */
const renderedViews = new WeakMap<RequestView, string>();

function renderViewOnce(view: RequestView): string {
  const known = renderedViews.get(view);
  if (known !== undefined) return known;
  const rendered = renderRequestView(view);
  renderedViews.set(view, rendered);
  return rendered;
}

function classifyTurn(
  prev: RequestView,
  next: RequestView,
  commonPrefixBytes: number,
  nextLength: number,
  prevHeadLength: number
): PrefixTurnClass {
  const prevTools = prev.tools ? serializeToolSpecs(prev.tools) : "null";
  const nextTools = next.tools ? serializeToolSpecs(next.tools) : "null";
  const prevKw = prev.templateKwargs ?? "";
  const nextKw = next.templateKwargs ?? "";
  if (prevTools !== nextTools || prevKw !== nextKw) return "CONFIG-SWITCH";

  // The whole previous request is the head: recurrent-model servers resume
  // only at the previous prompt end or fixed checkpoints, so a request that is
  // not a byte prefix of the next costs a fallback, however small the moved
  // suffix (run-control-delivery.ts).
  // Append-only: next still starts with the already-served head. Large tool
  // results shrink reusePercent of *next* without moving that prefix — a
  // percentage-of-next gate labeled those turns HISTORY-REWRITE.
  if (commonPrefixBytes >= prevHeadLength) return "normal";

  const reusePercent = nextLength === 0 ? 0 : (100 * commonPrefixBytes) / nextLength;
  if (reusePercent < 5) return "KALT";
  return "HISTORY-REWRITE";
}

/** Compare two consecutive request views by their rendered bytes. */
export function measurePrefixReuse(previous: RequestView, next: RequestView): PrefixReuseResult {
  const previousRender = renderViewOnce(previous);
  const nextRender = renderViewOnce(next);
  const commonPrefixBytes = longestCommonPrefixLength(previousRender, nextRender);
  const reusePercent = nextRender.length === 0 ? 0 : (100 * commonPrefixBytes) / nextRender.length;
  return {
    previousRender,
    nextRender,
    commonPrefixBytes,
    reusePercent,
    turnClass: classifyTurn(
      previous,
      next,
      commonPrefixBytes,
      nextRender.length,
      previousRender.length
    )
  };
}

export type { PrefixTurnClass };
