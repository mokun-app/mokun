/**
 * Recover ReAct-style text tool calls that local models invent when native
 * tool calling fails — e.g.:
 *
 *   [tools]
 *   ---
 *   action: load_skill
 *   action_input: { "skill_id": "image" }
 *   ---
 *   [/tools]
 *
 * Same class as XML `<tool_call>` recovery: promote to ProviderToolCall when
 * possible, and always strip leftovers so they never reach the chat UI.
 */
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import type { CallBlock } from "../dialect/dialect-types.js";

const REACT_BLOCK_RE = /\[tools\]\s*([\s\S]*?)\s*\[\/tools\]/gi;
const REACT_OPEN_RE = /\[tools\]/i;
export const REACT_CALL_BLOCK: CallBlock = {
  open: "\\[tools\\](?=[^`~]*?(?:---|action\\s*:))",
  close: "\\[/tools\\]"
};

export function hasReactTextToolMarkup(text: string): boolean {
  return REACT_OPEN_RE.test(text) || /\[\/tools\]/i.test(text);
}

/**
 * Strip complete and incomplete ReAct tool blocks from user-visible text.
 * Incomplete open `[tools]` truncates from that marker (streaming / remnant).
 */
export function stripReactTextToolMarkup(text: string): string {
  let result = text.replace(REACT_BLOCK_RE, "");
  const open = result.search(REACT_OPEN_RE);
  if (open >= 0) {
    result = result.slice(0, open);
  }
  result = result.replace(/\[\/tools\]/gi, "");
  return result.trim();
}

function parseActionInput(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return { value: parsed };
  } catch {
    // Bare string / scalar action_input — keep as a single field so callers
    // still see something rather than dropping the call.
    return { value: trimmed };
  }
}

/** Extract a JSON object/array starting at `start`, or null if unbalanced. */
export function takeJsonValue(text: string, start: number): { raw: string; end: number } | null {
  const open = text[start];
  if (open !== "{" && open !== "[") return null;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escape) {
        escape = false;
      } else if (ch === "\\") {
        escape = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        return { raw: text.slice(start, i + 1), end: i + 1 };
      }
    }
  }
  return null;
}

function parseReactBlockBody(body: string): ProviderToolCall[] {
  const calls: ProviderToolCall[] = [];
  const actionRe = /action\s*:\s*([A-Za-z0-9_./-]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = actionRe.exec(body)) !== null) {
    const name = (match[1] ?? "").trim();
    if (!name) continue;
    const afterAction = body.slice(match.index + match[0].length);
    const inputLabel = afterAction.match(/^\s*action_input\s*:\s*/i);
    if (!inputLabel) continue;
    const valueStart = match.index + match[0].length + inputLabel[0].length;
    const rest = body.slice(valueStart).replace(/^\s+/, "");
    const trimmedStart = valueStart + (body.slice(valueStart).length - rest.length);
    let rawArgs = "";
    const json = takeJsonValue(body, trimmedStart);
    if (json) {
      rawArgs = json.raw;
      actionRe.lastIndex = json.end;
    } else {
      // Scalar / one-line value until newline or next action.
      const line = rest.match(/^[^\n]+/);
      rawArgs = (line?.[0] ?? "").trim();
      actionRe.lastIndex = trimmedStart + rawArgs.length;
    }
    const args = parseActionInput(rawArgs);
    calls.push({
      id: `call_react_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      type: "function",
      function: { name, arguments: JSON.stringify(args) }
    });
  }
  return calls;
}

/**
 * Extract ReAct `[tools]` blocks into native tool calls and return cleaned text.
 * Does not mutate the input string — callers assign `cleaned` back.
 */
export function extractReactTextToolCalls(text: string): {
  calls: ProviderToolCall[];
  cleaned: string;
} {
  const calls: ProviderToolCall[] = [];
  let cleaned = text;
  const source = text;
  REACT_BLOCK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = REACT_BLOCK_RE.exec(source)) !== null) {
    const body = match[1] ?? "";
    const parsed = parseReactBlockBody(body);
    if (parsed.length === 0) continue;
    calls.push(...parsed);
    cleaned = cleaned.replace(match[0], "");
  }
  cleaned = cleaned.replace(/\n{3,}/g, "\n\n").trim();
  return { calls, cleaned };
}
