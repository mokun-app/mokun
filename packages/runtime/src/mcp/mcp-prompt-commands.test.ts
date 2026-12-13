import { describe, expect, it, vi } from "vitest";

import {
  buildComposerCommandContext,
  mcpPromptCommandHint,
  parseMcpPromptCommand,
  resolveComposerCommandHint,
  stripComposerCommand
} from "../agent/commands.js";
import { McpToolBridge } from "./mcp-tool-bridge.js";

function fakeClient(id: string) {
  const getPrompt = vi.fn(
    async ({ name, arguments: args }: { name: string; arguments?: Record<string, string> }) => ({
      messages: [
        { role: "user", content: { type: "text", text: `${name}:${JSON.stringify(args ?? {})}` } }
      ]
    })
  );
  const sdkClient = {
    getServerCapabilities: () => ({ prompts: {} }),
    listPrompts: async () => ({
      prompts: [
        {
          name: "review",
          description: "Review a PR",
          arguments: [{ name: "pr" }, { name: "focus" }]
        }
      ]
    }),
    getPrompt
  };
  const withAuthorization = <T>(run: (sdk: typeof sdkClient) => Promise<T>) => run(sdkClient);
  return { client: { id, sdkClient, withAuthorization } as never, getPrompt };
}

describe("MCP prompts as slash commands", () => {
  it("parses Claude's /mcp__server__prompt spelling with its words", () => {
    const parsed = parseMcpPromptCommand("/mcp__github__review 42 security only");
    expect(parsed?.hint).toMatchObject({
      id: "mcp__github__review",
      mcpServer: "github",
      mcpPrompt: "review",
      source: "mcp-prompt"
    });
    expect(parsed?.words).toEqual(["42", "security", "only"]);
    expect(parseMcpPromptCommand("/compact")).toBeUndefined();
    expect(stripComposerCommand("/mcp__github__review 42", parsed!.hint)).toBe("42");
  });

  it("keeps a client-sent prompt hint and labels the command context", () => {
    const hint = mcpPromptCommandHint({ server: "github", name: "review", arguments: ["pr"] });
    expect(hint.argumentHint).toBe("[pr]");
    expect(resolveComposerCommandHint(hint)?.mcpPrompt).toBe("review");
    expect(buildComposerCommandContext(hint)).toContain("prompt command");
  });

  it("lists every connected server's prompts and maps positional words onto arguments", async () => {
    const bridge = new McpToolBridge();
    const { client, getPrompt } = fakeClient("github");
    bridge.addClient(client);

    expect(await bridge.listPromptCommands()).toEqual([
      { server: "github", name: "review", description: "Review a PR", arguments: ["pr", "focus"] }
    ]);
    const text = await bridge.renderPromptCommand("github", "review", ["42", "security", "only"]);
    expect(getPrompt).toHaveBeenCalledWith({
      name: "review",
      arguments: { pr: "42", focus: "security only" }
    });
    expect(text).toContain("review:");
  });
});
