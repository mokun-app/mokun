/**
 * What a chat template can be told, read from its syntax tree. Unlike
 * `template-reasoning-probe.ts` it never renders the template, so it also
 * suits files anyone may have uploaded and nobody chose to run yet.
 */
import { Template } from "@huggingface/jinja";

import { noteSuppressedError } from "../utils/unknown-error.js";

export interface TemplateAbilities {
  /** It writes tools into the prompt. */
  tools: boolean;
  /** Thinking can be switched. */
  thinking: boolean;
}

/** The switches inference servers pass to templates (`chat_template_kwargs`). */
const THINKING = ["enable_thinking", "thinking", "reasoning_effort"];

function namesIn(tree: unknown): Set<string> {
  const names = new Set<string>();
  const open: unknown[] = [tree];
  while (open.length > 0) {
    const node = open.pop();
    if (Array.isArray(node)) for (const item of node) open.push(item);
    else if (node instanceof Map) for (const entry of node) open.push(entry);
    else if (node && typeof node === "object") {
      const { type, value } = node as { type?: unknown; value?: unknown };
      if (type === "Identifier" && typeof value === "string") names.add(value);
      open.push(Object.values(node));
    }
  }
  return names;
}

/** Undefined when the template cannot be read. */
export function templateAbilities(source: string): TemplateAbilities | undefined {
  try {
    const names = namesIn(new Template(source).parsed);
    return { tools: names.has("tools"), thinking: THINKING.some((name) => names.has(name)) };
  } catch (error) {
    noteSuppressedError("template-variables.parse", error, "probe");
    return undefined;
  }
}
