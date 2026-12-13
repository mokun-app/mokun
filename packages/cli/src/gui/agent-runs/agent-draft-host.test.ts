import { describe, expect, it, vi } from "vitest";

import type { GuiRuntimeContext } from "../gui-runtime-context.js";
import { agentDraftCatalog, draftAgentRoute } from "./agent-draft-host.js";

vi.mock("../wire-agent-controller-serving.js", () => ({
  appDefaultPickOf: () => ({ provider: "lmstudio", model: "default-model" })
}));

const reply = {
  title: "T",
  name: "daily",
  description: "d",
  triggers: [],
  tools: ["mcp_linear_list_issues"],
  grants: [],
  notifyMode: "always",
  prompt: "p"
};

function context() {
  const createChatCompletion = vi.fn(async () => ({
    id: "x",
    model: "m",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: JSON.stringify(reply) },
        finish_reason: "stop"
      }
    ]
  }));
  const gatewayForRole = vi.fn(() => ({ createChatCompletion }));
  const ctx = {
    settings: { provider: "lmstudio" },
    mcpStacks: {
      focusedRoot: () => "/projects/alpha",
      peek: () => ({
        enabledServers: [{ name: "linear" }],
        tools: [
          { name: "mcp_linear_list_issues", serverId: "linear", readOnly: true },
          { name: "mcp_linear_create_issue", serverId: "linear" }
        ]
      })
    },
    roleGateways: { gatewayForRole }
  } as unknown as GuiRuntimeContext;
  return { ctx, gatewayForRole, createChatCompletion };
}

describe("agent draft host", () => {
  it("offers the live MCP tools by server next to the builtin surface", () => {
    const catalog = agentDraftCatalog(context().ctx);
    expect(catalog.mcpServers).toEqual([
      {
        id: "linear",
        tools: ["mcp_linear_list_issues", "mcp_linear_create_issue"]
      }
    ]);
    expect(catalog.tools.length).toBeGreaterThan(0);
  });

  it("drafts on the app default model unless the request names one", async () => {
    const { ctx, gatewayForRole, createChatCompletion } = context();
    const out = await draftAgentRoute(ctx, { text: "every morning, my issues" });
    expect(out).toMatchObject({ success: true, draft: { name: "daily" } });
    expect(gatewayForRole).toHaveBeenCalledWith("main", {
      provider: "lmstudio",
      model: "default-model"
    });
    await draftAgentRoute(ctx, { text: "x", model: { provider: "openai", id: "gpt-x" } });
    expect(gatewayForRole).toHaveBeenLastCalledWith("main", { provider: "openai", model: "gpt-x" });
    expect(createChatCompletion).toHaveBeenCalledTimes(2);
  });
});
