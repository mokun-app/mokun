/**
 * In-process 2026-07-28 HTTP: createMcpHandler + StreamableHTTPClientTransport
 * `{ fetch: handler.fetch }`. No sockets, no Linear.
 *
 * Pins: elicitation `input_required` → existing HITL mapper; a sampling leg
 * must not call an LLM because Mokun does not advertise sampling.
 */
import { StreamableHTTPClientTransport, type FetchLike } from "@modelcontextprotocol/client";
import {
  acceptedContent,
  createMcpHandler,
  inputRequired,
  McpServer,
  type McpHttpHandler
} from "@modelcontextprotocol/server";
import { afterEach, describe, expect, it } from "vitest";

import { createMcpClient, type McpClientHandlers } from "./mcp-capabilities.js";
import { elicitViaParkedUserInput, type ParkUserInput } from "./mcp-elicitation.js";

function buildFixtureServer(): McpServer {
  const server = new McpServer(
    { name: "mokun-era-fixture", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  server.registerTool(
    "ask_confirm",
    { description: "Confirm via 2026 input_required." },
    async (ctx) => {
      const accepted = acceptedContent<{ confirm?: boolean }>(ctx.mcpReq.inputResponses, "confirm");
      if (accepted?.confirm !== true) {
        return inputRequired({
          inputRequests: {
            confirm: inputRequired.elicit({
              message: "Create the issue?",
              requestedSchema: {
                type: "object",
                properties: { confirm: { type: "boolean", title: "Create it" } },
                required: ["confirm"]
              }
            })
          }
        });
      }
      return { content: [{ type: "text", text: "created" }] };
    }
  );

  server.registerTool("need_sample", { description: "Sampling MRTR leg." }, async () =>
    inputRequired({
      inputRequests: {
        draft: inputRequired.createMessage({
          messages: [{ role: "user", content: { type: "text", text: "draft a title" } }],
          maxTokens: 8
        })
      }
    })
  );

  return server;
}

function asFetch(handler: McpHttpHandler): FetchLike {
  return (input, init) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    return handler.fetch(request);
  };
}

async function connectFixture(handlers?: McpClientHandlers) {
  const http = createMcpHandler(buildFixtureServer);
  const client = createMcpClient("era-fixture", handlers, {
    versionNegotiation: { mode: "auto" }
  });
  const transport = new StreamableHTTPClientTransport(new URL("http://127.0.0.1/mcp"), {
    fetch: asFetch(http)
  });
  await client.connect(transport);
  return { client, http, transport };
}

describe("2026 HTTP in-process fixture", () => {
  let cleanup: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await cleanup?.();
    cleanup = undefined;
  });

  it("maps input_required elicitation onto parked HITL and finishes the tool", async () => {
    const park: ParkUserInput = async (request) => ({
      answers: request.steps.map((step) => ({
        stepId: step.id,
        answer: "Yes",
        optionId: "true"
      }))
    });
    const { client, http, transport } = await connectFixture({
      elicitation: (params) => elicitViaParkedUserInput(park, params)
    });
    cleanup = async () => {
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
      await http.close().catch(() => {});
    };

    const result = await client.request({
      method: "tools/call",
      params: { name: "ask_confirm", arguments: {} }
    });
    const text = (result.content ?? [])
      .filter((block): block is { type: "text"; text: string } => block.type === "text")
      .map((block) => block.text)
      .join("\n");
    expect(text).toContain("created");
  }, 20_000);

  it("refuses a sampling input_required leg without calling an LLM", async () => {
    const { client, http, transport } = await connectFixture();
    cleanup = async () => {
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
      await http.close().catch(() => {});
    };

    await expect(
      client.request({
        method: "tools/call",
        params: { name: "need_sample", arguments: {} }
      })
    ).rejects.toThrow();
  }, 20_000);
});
