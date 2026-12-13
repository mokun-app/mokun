/**
 * Middleware chain for tool execution.
 *
 * Inspired by late-main's [`ToolMiddleware`](references/late-main/internal/common/interfaces.go:12-13)
 * which wraps a `ToolRunner` to intercept tool calls before they execute.
 *
 * This pattern enables cross-cutting concerns — logging, permissions, failure
 * tracking — without coupling them to individual tools or the orchestrator.
 */

import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";

// ---------------------------------------------------------------------------
// Core types
// ---------------------------------------------------------------------------

/**
 * A `ToolRunner` executes a single tool call and returns its result string.
 */
export type ToolRunner = (toolCall: ProviderToolCall) => Promise<string>;

/**
 * A `ToolMiddleware` wraps a `ToolRunner`, allowing interception of the call
 * before and/or after execution.
 *
 * The middleware receives `next` (the inner runner) and returns a new runner
 * that will be called instead. Middlewares are composed in reverse order so
 * the first registered middleware is the outermost wrapper.
 */
export type ToolMiddleware = (next: ToolRunner) => ToolRunner | undefined;

// ---------------------------------------------------------------------------
// Utility: compose middlewares
// ---------------------------------------------------------------------------

/**
 * Compose an array of middleware functions into a single `ToolRunner`.
 *
 * Given `[mw1, mw2, mw3]` and a base runner `base`, the result is:
 * `mw1(mw2(mw3(base)))` — first middleware is outermost.
 *
 * This mirrors late-main's composition at
 * [`executor/executor.go:68-71`](references/late-main/internal/executor/executor.go:68).
 */
export function composeMiddlewares(
  middlewares: ToolMiddleware[],
  baseRunner: ToolRunner
): ToolRunner {
  let runner: ToolRunner = baseRunner;

  // Reverse iteration so first middleware is outermost.
  for (let i = middlewares.length - 1; i >= 0; i--) {
    const mw = middlewares[i];
    if (mw) {
      const result = mw(runner);
      if (result) {
        runner = result;
      }
    }
  }

  return runner;
}
