import type { Client } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";

import {
  getPromptText,
  listPromptsText,
  listResourcesText,
  readResourceText,
  serverSupports
} from "./mcp-resource-prompt.js";

function mockClient(overrides: Partial<Record<string, unknown>>): Client {
  return overrides as unknown as Client;
}

describe("serverSupports", () => {
  it("reflects the server's advertised capabilities", () => {
    const client = mockClient({
      getServerCapabilities: () => ({ resources: {}, tools: {} })
    });
    expect(serverSupports(client, "resources")).toBe(true);
    expect(serverSupports(client, "prompts")).toBe(false);
  });

  it("is false before capabilities are known", () => {
    const client = mockClient({ getServerCapabilities: () => undefined });
    expect(serverSupports(client, "resources")).toBe(false);
  });
});

describe("listResourcesText", () => {
  it("renders resources and templates", async () => {
    const client = mockClient({
      listResources: async () => ({
        resources: [
          { uri: "file:///a.md", name: "A", mimeType: "text/markdown", description: "note A" }
        ]
      }),
      listResourceTemplates: async () => ({
        resourceTemplates: [{ uriTemplate: "db://{table}", name: "table" }]
      })
    });

    const text = await listResourcesText(client);
    expect(text).toContain("file:///a.md");
    expect(text).toContain("(A)");
    expect(text).toContain("[text/markdown]");
    expect(text).toContain("db://{table}");
  });

  it("tolerates servers without templates", async () => {
    const client = mockClient({
      listResources: async () => ({ resources: [] }),
      listResourceTemplates: async () => {
        throw new Error("method not found");
      }
    });
    const text = await listResourcesText(client);
    expect(text).toContain("No concrete resources exposed.");
  });
});

describe("readResourceText", () => {
  it("inlines text and notes binary blobs", async () => {
    const client = mockClient({
      readResource: async ({ uri }: { uri: string }) => ({
        contents:
          uri === "file:///a.md"
            ? [{ uri, text: "hello" }]
            : [{ uri, blob: "AAAA", mimeType: "image/png" }]
      })
    });
    expect(await readResourceText(client, "file:///a.md")).toContain("hello");
    const bin = await readResourceText(client, "file:///img.png");
    expect(bin).toContain("Binary resource");
    expect(bin).toContain("image/png");
  });
});

describe("prompts", () => {
  it("lists prompt templates with their arguments", async () => {
    const client = mockClient({
      listPrompts: async () => ({
        prompts: [
          {
            name: "create-ticket",
            description: "Open a Jira ticket",
            arguments: [{ name: "title", required: true, description: "summary" }]
          }
        ]
      })
    });
    const text = await listPromptsText(client);
    expect(text).toContain("create-ticket");
    expect(text).toContain("title (required): summary");
  });

  it("renders a prompt's resolved messages", async () => {
    const client = mockClient({
      getPrompt: async ({
        name,
        arguments: args
      }: {
        name: string;
        arguments?: Record<string, string>;
      }) => ({
        description: `prompt ${name}`,
        messages: [{ role: "user", content: { type: "text", text: `hi ${args?.who ?? ""}` } }]
      })
    });
    const text = await getPromptText(client, "greet", { who: "team" });
    expect(text).toContain("prompt greet");
    expect(text).toContain("user: hi team");
  });
});
