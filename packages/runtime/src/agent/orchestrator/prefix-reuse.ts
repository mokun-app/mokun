/**
 * Prefix-reuse metric.
 *
 * Same approximation as `scripts/kv-audit.mjs`: render tools + ChatML-ish
 * messages, then measure the longest common prefix between two consecutive
 * request views. Absolute token counts are approximate; the *divergence
 * position* is exact because both sides use the same renderer — which is what
 * a regression test needs.
 */

import type {
  ProviderMessage,
  ProviderToolDefinition
} from "../../provider/openai-compatible-gateway.js";
import { serializeToolSpecs } from "../wire-tool-specs.js";

export interface RequestView {
  messages: ProviderMessage[];
  tools?: ProviderToolDefinition[] | undefined;
  /** Serialized template kwargs / thinking flag — part of the cacheable head. */
  templateKwargs?: string | undefined;
}

export type PrefixTurnClass = "normal" | "CONFIG-SWITCH" | "HISTORY-REWRITE" | "KALT";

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
    return content.map((part) => (part.type === "text" ? part.text : `[${part.type}]`)).join("");
  }
  return JSON.stringify(content);
}

/** ChatML-ish message render — mirrors `scripts/kv-audit.mjs`. */
export function renderMessage(message: ProviderMessage): string {
  let out = `<|im_start|>${message.role}\n${contentString(message.content)}`;
  if (message.tool_calls) out += `\nTOOLCALLS:${JSON.stringify(message.tool_calls)}`;
  if (message.tool_call_id) out += `\nTCID:${message.tool_call_id}`;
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

/** Compare two consecutive request views the way `kv-audit.mjs` does. */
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
