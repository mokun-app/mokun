#!/usr/bin/env node
/**
 * Minimal stdio MCP server for `mcp-progress.test.ts`: `slow_count` sends
 * `notifications/progress` for the caller's progress token before it answers;
 * `live_job` reports progress every `intervalMs` for `steps` steps (a long
 * generation that stays alive); `silent_job` waits `waitMs` without a word.
 * Same v2 serving entry as the live-eval echo fixture.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

function buildServer() {
  const mcp = new McpServer(
    { name: "mokun-progress-fixture", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  mcp.server.setRequestHandler("tools/list", async () => ({
    tools: [
      {
        name: "slow_count",
        description: "Counts to three and reports progress.",
        inputSchema: { type: "object", properties: {} }
      },
      {
        name: "live_job",
        description: "Reports progress at an interval, then answers.",
        inputSchema: {
          type: "object",
          properties: { steps: { type: "number" }, intervalMs: { type: "number" } }
        }
      },
      {
        name: "silent_job",
        description: "Waits without reporting, then answers.",
        inputSchema: { type: "object", properties: { waitMs: { type: "number" } } }
      }
    ]
  }));

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  mcp.server.setRequestHandler("tools/call", async (request, ctx) => {
    const progressToken = ctx.mcpReq._meta?.progressToken;
    const args = request.params.arguments ?? {};
    if (request.params.name === "live_job") {
      for (let step = 1; step <= args.steps; step++) {
        await sleep(args.intervalMs);
        if (progressToken !== undefined) {
          await ctx.mcpReq.notify({
            method: "notifications/progress",
            params: { progressToken, progress: step, total: args.steps }
          });
        }
      }
      await sleep(20);
      return { content: [{ type: "text", text: "job done" }] };
    }
    if (request.params.name === "silent_job") {
      await sleep(args.waitMs);
      return { content: [{ type: "text", text: "silent done" }] };
    }
    if (progressToken !== undefined) {
      for (let step = 1; step <= 3; step++) {
        await ctx.mcpReq.notify({
          method: "notifications/progress",
          params: { progressToken, progress: step, total: 3, message: "Counting" }
        });
        // Spaced like real work, the last one included: the client SDK runs
        // notification handlers in a microtask but settles a response at once
        // (dropping its progress handler), so a notification read in the same
        // chunk as the response is lost.
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
    return {
      content: [{ type: "text", text: progressToken === undefined ? "no-token" : "counted" }]
    };
  });

  return mcp;
}

serveStdio(() => buildServer(), { legacy: "serve" });
