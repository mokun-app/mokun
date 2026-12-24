/**
 * The nested-call channel a batch's tools run their own calls through
 * (`NestedToolCalls`, `tools/tool-call-context.ts`). A call goes through the
 * same middleware chain as a model-made call — permission plane, PreToolUse
 * hooks, plan mode, dry run — as a one-call batch of its own, so a group
 * question of the outer batch never answers for it. What it returned is noted
 * on the provenance ledger, so a later call that reuses it at a high-risk sink
 * is judged like one the model wrote after reading it.
 */

import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import type { NestedToolCalls } from "../tools/tool-call-context.js";
import { runWithToolBatch } from "./permission/permission-batch-ask.js";
import type { UntrustedContentLedger } from "./provenance/untrusted-content-ledger.js";
import { composeMiddlewares, type ToolMiddleware } from "./tool-middleware.js";

export function bindNestedToolCalls(
  middlewares: readonly ToolMiddleware[],
  ledger: UntrustedContentLedger | undefined,
  workspaceRoot: string | undefined
): NestedToolCalls {
  return {
    async run(call: ProviderToolCall, execute: (args: string) => Promise<string>) {
      let ran = false;
      const runner = composeMiddlewares([...middlewares], (admitted) => {
        ran = true;
        return execute(admitted.function.arguments);
      });
      const output = await runWithToolBatch([call], () => runner(call));
      if (ran) {
        ledger?.noteToolResultFlow(
          call.function.name,
          call.function.arguments,
          output,
          workspaceRoot
        );
      }
      return output;
    }
  };
}
