// ── Agent controller MCP wiring ──────────────────────────────────────────
// The global add path of the Connectors tile.
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { writeSealedServerJson } from "@mokun/runtime";

/**
 * Write a global mcp.json entry and attach it — the one add path for the
 * Connectors tile (`addMcpServerGlobal`) and model-side connector consent. A
 * global server joins every project's stack, so all live stacks reload and the
 * focused chat's project starts if nothing has.
 * `waitForAttach: false` returns once mcp.json is written so the tile can flip
 * to Connected; a remote OAuth server 401s on initialize, which starts the
 * browser sign-in in the background.
 */
export async function addGlobalMcpServer(
  ctx: Pick<GuiRuntimeContext, "mcpServerManager" | "mcpStacks" | "reportError">,
  json: string,
  waitForAttach = true
): Promise<void> {
  await writeSealedServerJson(json, {}, (sealed) => ctx.mcpServerManager.addGlobalServer(sealed));
  const attach = (): Promise<void> => ctx.mcpStacks.reloadAll(ctx.mcpStacks.focusedRoot());
  if (waitForAttach) {
    await attach();
    return;
  }
  void attach().catch((err: unknown) => ctx.reportError("mcp", err));
}
