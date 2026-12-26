/**
 * Nested AGENTS.md on-touch admit (Code-Mode Prompt AGENTS.md Conformance).
 *
 * Root instructions stay on the Context Epoch baseline. The nearest subtree
 * file is appended once via `addSystemNoticeOnce` so the prefix stays cold.
 */

import path from "node:path";

import { collectNestedInstructionAdmits } from "../../../tools/project-instructions.js";
import { callNeverRan } from "../turn-budget-rollback.js";
import { parseWriteToolPaths } from "../../turn/tool-call/tool-call-parsing.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../../dialect/tool-arg-normalize.js";

function collectTouchedRelPaths(calls: readonly ProviderToolCall[]): string[] {
  const out: string[] = [];
  for (const call of calls) {
    out.push(...parseWriteToolPaths(call.function.name, call.function.arguments));
    const args = parseNormalizedToolArguments(call.function.arguments, {
      toolName: call.function.name
    });
    if (typeof args.path === "string" && args.path.trim()) out.push(args.path.trim());
    if (Array.isArray(args.paths)) {
      for (const entry of args.paths) {
        if (typeof entry === "string" && entry.trim()) out.push(entry.trim());
      }
    }
  }
  return [...new Set(out)];
}

/** Admit nearest nested instruction file after the first read or write under that tree. */
export function applyNestedInstructionAdmits(ctx: PostEffectContext): void {
  if (!ctx.isCodeMode) return;
  const admits = collectNestedInstructionAdmits({
    workspaceRoot: ctx.workspaceRoot,
    // A refused call touched nothing: its subtree's rules are not due yet.
    touchedRelPaths: collectTouchedRelPaths(
      ctx.regularCalls.filter((_, index) => !callNeverRan(ctx.results[index]))
    ),
    alreadyAdmitted: ctx.loopCtx.files.admittedNestedInstructionRelPaths
  });
  for (const admit of admits) {
    ctx.loopCtx.files.admittedNestedInstructionRelPaths.add(admit.relPath);
    if (ctx.arrivedFromOutside?.(path.resolve(ctx.workspaceRoot, admit.relPath))) continue;
    ctx.history.addSystemNoticeOnce(admit.notice);
  }
}
