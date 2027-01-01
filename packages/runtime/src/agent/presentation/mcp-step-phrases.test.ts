import { describe, expect, it } from "vitest";
import { deriveStepDetail } from "./display-detail.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { bridgedMcpToolName, setLiveMcpServerIds } from "../../tools/mcp-tool-names.js";
import { resolveMcpRailTitle } from "./mcp-step-phrases.js";
import { localizeStepMessage } from "../../display-catalog/step-phrases.js";

const FOLDERS = JSON.stringify({
  folders: [
    {
      id: "AAMkADk3NzY0Y2QyLTc0NDEtNGRiMC1iMTk0LTYwZDEzNzE2NzA0YgAuAAAAAAD",
      displayName: "Garden Club",
      totalItemCount: 1098,
      unreadItemCount: 3,
      lastModifiedDateTime: "2026-03-04T09:30:00"
    },
    { id: "AAMkADk3NzY0Y2QyLTc0NDEtNGRiMC1iMTk0LTYwZDEzNzE2NzA0Yg", displayName: "Receipts" }
  ]
});

function presentGatewayCall(args: Record<string, unknown>, rawOutput: string) {
  return buildToolPresentation({
    toolName: "mcp_gateway_gateway_call_tool",
    args,
    phase: "completed",
    rawOutput
  });
}

describe("MCP gateway step titles", () => {
  it.each(["failed", "cancelled"] as const)("names the connector under a %s step", (phase) => {
    const step = buildToolPresentation({
      toolName: "mcp_library_renew_loan",
      args: { name: "Ines Ferro" },
      phase
    });
    expect(step.subtitle).toBe("Library · Renew Loan");
  });

  it("names a proxy call from its app and inner action, never the gateway", () => {
    const presentation = presentGatewayCall(
      {
        tool_name: "outlook_mail_list_folders_1517",
        app: "Outlook Mail",
        arguments: { top: 20 }
      },
      FOLDERS
    );
    expect(presentation.title).toBe("Outlook Mail · List folders");
  });

  it("takes the app from the result when the call omits it", () => {
    const presentation = presentGatewayCall(
      { tool: "teams_chat_read_messages", arguments: { chat: "x" } },
      JSON.stringify({ connection: "teams_chat", messages: [] })
    );
    expect(presentation.title).toBe("Teams Chat · Read messages");
  });

  it("reads a listing of actions as one calm phrase", () => {
    const listing = JSON.stringify([
      { name: "garden_plan_beds", description: "Plans beds. Extra.", app: "Garden Planner" },
      { name: "garden_water_log", description: "Logs watering.", app: "Garden Planner" }
    ]);
    const presentation = buildToolPresentation({
      toolName: "mcp_gateway_gateway_list_tools",
      args: {},
      phase: "completed",
      rawOutput: listing
    });
    expect(presentation.title).toBe("Looked up available actions");
    expect(presentation.subtitle).toBe("Garden Planner");
    expect(presentation.phrases?.title?.key).toBe("title.mcp_looked_up_actions");
  });

  it("drops a repeated server name and numeric suffix from an ordinary MCP tool", () => {
    const presentation = buildToolPresentation({
      toolName: "mcp_pantry_pantry_find_item_42",
      args: {},
      phase: "completed",
      rawOutput: "3 jars"
    });
    expect(presentation.title).toBe("Pantry · Find Item");
  });

  it("keeps a failed call on the generic failure title", () => {
    const presentation = buildToolPresentation({
      toolName: "mcp_gateway_gateway_call_tool",
      args: { tool_name: "mail_list_folders", app: "Mail" },
      phase: "failed",
      isError: true,
      rawOutput: "boom"
    });
    expect(presentation.title).not.toContain("List folders");
  });
});

describe("MCP result list", () => {
  it("lists records by human fields and hides ids", () => {
    const detail = deriveStepDetail({
      toolName: "mcp_gateway_gateway_call_tool",
      output: FOLDERS,
      failed: false
    });
    expect(detail?.list?.records[0]).toEqual({
      title: "Garden Club",
      fields: [
        { label: "Total item count", value: "1098" },
        { label: "Unread item count", value: "3" },
        { label: "Last modified date time", value: "2026-03-04 09:30" }
      ]
    });
    expect(detail?.list?.records[1]).toEqual({ title: "Receipts" });
    expect(detail?.list?.rawLabel).toBe("Show raw output");
    expect(JSON.stringify(detail?.list)).not.toContain("AAMk");
    expect(detail?.output?.preview).toContain('"folders"');
  });

  it("caps the rows and counts the rest", () => {
    const rows = Array.from({ length: 15 }, (_, index) => ({ name: `Bed ${index + 1}` }));
    const detail = deriveStepDetail({
      toolName: "mcp_garden_list",
      output: JSON.stringify(rows),
      failed: false
    });
    expect(detail?.list?.records).toHaveLength(12);
    expect(detail?.list?.moreLabel).toBe("+3 more");
  });

  it("shows tool schemas as names and descriptions, not schema JSON", () => {
    const detail = deriveStepDetail({
      toolName: "mcp_gateway_gateway_get_tool_schemas",
      output: JSON.stringify([
        {
          name: "mail_list_folders_1517",
          description: "Lists mail folders. Paginated.",
          input_schema: { type: "object", properties: { top: { type: "number" } } },
          call_with: { tool_name: "mail_list_folders_1517" }
        }
      ]),
      failed: false
    });
    expect(detail?.list?.records).toEqual([
      {
        title: "Mail list folders",
        fields: [{ label: "Description", value: "Lists mail folders." }]
      }
    ]);
  });

  it("gives plain-text results no list", () => {
    const detail = deriveStepDetail({
      toolName: "mcp_pantry_lookup",
      output: "3 jars of tomato sauce",
      failed: false
    });
    expect(detail?.list).toBeUndefined();
  });

  it("localizes the list controls", () => {
    const rows = Array.from({ length: 14 }, (_, index) => ({ name: `Bed ${index}` }));
    const detail = deriveStepDetail({
      toolName: "mcp_garden_list",
      output: JSON.stringify(rows),
      failed: false
    });
    const message = { presentation: { kind: "tool", detail } };
    const localized = localizeStepMessage(message, "de") as typeof message;
    const list = (
      localized.presentation.detail as { list: { rawLabel: string; moreLabel: string } }
    ).list;
    expect(list.rawLabel).toBe("Rohausgabe anzeigen");
    expect(list.moreLabel).toBe("+2 weitere");
  });

  it("names the owning server even when its id contains an underscore", () => {
    setLiveMcpServerIds(["team_wiki", "wiki"]);
    try {
      const presented = buildToolPresentation({
        toolName: "mcp_team_wiki_search_pages",
        args: {},
        phase: "completed",
        rawOutput: "{}"
      });
      expect(presented.mcpServer).toBe("Team wiki");
      expect(
        buildToolPresentation({ toolName: "workspace_read", args: {}, phase: "completed" })
          .mcpServer
      ).toBeUndefined();
    } finally {
      setLiveMcpServerIds([]);
    }
  });
});

describe("MCP rail title", () => {
  it("resolves a server id containing an underscore against the live ids", () => {
    const owner = {};
    setLiveMcpServerIds(["team_notes"], owner);
    try {
      expect(resolveMcpRailTitle("mcp_team_notes_search_pages")).toBe("Team notes · Search Pages");
      expect(resolveMcpRailTitle("mcp_team_notes_team_notes_search")).toBe("Team notes · Search");
      expect(resolveMcpRailTitle(bridgedMcpToolName("team_notes", "список задач"))).toBe(
        "Team notes"
      );
    } finally {
      setLiveMcpServerIds([], owner);
    }
  });
});
