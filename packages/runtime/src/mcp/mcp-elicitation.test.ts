import { describe, expect, it } from "vitest";

import {
  elicitationConversationFor,
  elicitationToUserInputSteps,
  resolveElicitationConversation,
  userInputAnswersToElicitResult
} from "./mcp-elicitation.js";
import { McpToolBridge } from "./mcp-tool-bridge.js";
import { runWithShellTaskOwner } from "../tools/definitions/handlers/shell/shell-task-owner.js";

describe("mcp elicitation → HITL", () => {
  it("maps enum and boolean schema properties to sequential ask-user steps", () => {
    const steps = elicitationToUserInputSteps({
      message: "Create the Linear issue?",
      requestedSchema: {
        type: "object",
        properties: {
          team: { type: "string", title: "Team", enum: ["ENG", "DES"] },
          confirm: { type: "boolean", title: "Create it" }
        },
        required: ["team"]
      }
    } as never);

    expect(steps).toHaveLength(2);
    expect(steps[0]?.id).toBe("team");
    expect(steps[0]?.kind).toBe("choice");
    expect(steps[0]?.options.map((option) => option.id)).toEqual(["ENG", "DES"]);
    expect(steps[1]?.kind).toBe("choice");
    expect(steps[1]?.options.map((option) => option.id)).toEqual(["true", "false"]);
  });

  it("turns a cancelled HITL pause into elicitation cancel", () => {
    expect(
      userInputAnswersToElicitResult(null, {
        message: "Go?",
        requestedSchema: { type: "object", properties: {} }
      } as never)
    ).toEqual({ action: "cancel" });
  });

  it("coerces answers back into the elicitation content object", () => {
    const params = {
      message: "Issue",
      requestedSchema: {
        type: "object",
        properties: {
          team: { type: "string", enum: ["ENG"] },
          count: { type: "integer" },
          ok: { type: "boolean" }
        }
      }
    } as never;
    expect(
      userInputAnswersToElicitResult(
        [
          { stepId: "team", answer: "ENG", optionId: "ENG" },
          { stepId: "count", answer: "3" },
          { stepId: "ok", answer: "Yes", optionId: "true" }
        ],
        params
      )
    ).toEqual({
      action: "accept",
      content: { team: "ENG", count: 3, ok: true }
    });
  });
});

describe("mcp elicitation → the conversation it belongs to", () => {
  it("prefers the run's own chat, then the one chat calling, else none (ambiguous)", () => {
    expect(
      resolveElicitationConversation({ ambientSessionId: "a", callingSessionIds: ["b", "c"] })
    ).toBe("a");
    expect(
      resolveElicitationConversation({ ambientSessionId: undefined, callingSessionIds: ["b"] })
    ).toBe("b");
    expect(
      resolveElicitationConversation({ ambientSessionId: undefined, callingSessionIds: ["b", "c"] })
    ).toBeUndefined();
    expect(
      resolveElicitationConversation({ ambientSessionId: undefined, callingSessionIds: [] })
    ).toBeUndefined();
  });

  it("the bridge knows which chats have a call open on a server while it runs", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const client = {
      id: "forms",
      deadlineMs: () => 30_000,
      // No resources / prompts: only the tool is bridged.
      sdkClient: { getServerCapabilities: () => ({}) },
      listTools: async () => [{ name: "ask", inputSchema: { type: "object" } }],
      callTool: async () => {
        await gate;
        return "ok";
      }
    };
    const bridge = new McpToolBridge();
    bridge.addClient(client as never);
    const tool = (await bridge.getTools()).find((t) => t.name === "mcp_forms_ask")!;

    const call = runWithShellTaskOwner({ orchestrator: {}, submit: {}, sessionId: "chat-a" }, () =>
      tool.execute("{}")
    );
    expect(bridge.conversationsCalling("forms")).toEqual(["chat-a"]);
    // A legacy request arrives outside any run: the one caller owns it.
    expect(elicitationConversationFor(bridge, "forms")).toBe("chat-a");
    // A 2026 input request is fulfilled inside the call's own run.
    expect(
      runWithShellTaskOwner({ orchestrator: {}, submit: {}, sessionId: "chat-b" }, () =>
        elicitationConversationFor(bridge, "forms")
      )
    ).toBe("chat-b");

    release();
    await call;
    expect(bridge.conversationsCalling("forms")).toEqual([]);
  });
});
