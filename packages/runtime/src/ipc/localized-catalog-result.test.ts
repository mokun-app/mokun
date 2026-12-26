import { describe, expect, it } from "vitest";
import { SHARED_CHAT_PROJECT_ID, SHARED_CHAT_SUMMARY } from "../workspace/chat-session-layout.js";
import { MCP_CONNECTOR_CATALOG } from "../mcp/connector-catalog.js";
import { PROVIDER_REGISTRY } from "../models/provider-registry.js";
import { localizeActionResult } from "./localized-state.js";

describe("localizeActionResult: runtime catalogs", () => {
  const providers = {
    providers: [
      { id: "opencodego", description: PROVIDER_REGISTRY.opencodego.description, name: "x" },
      { id: "custom:abc", description: PROVIDER_REGISTRY.custom.description },
      { id: "unknown", description: "kept" }
    ]
  };

  it("shows provider descriptions in the caller's language, custom slots included", () => {
    const result = localizeActionResult("listProviders", providers, "de") as typeof providers;
    expect(result.providers[0]?.description).toBe(
      "Open-Weight-Modelle fürs Programmieren im OpenCode-Go-Tarif"
    );
    expect(result.providers[1]?.description).toBe("Beliebiger OpenAI-kompatibler Endpunkt");
    expect(result.providers[2]?.description).toBe("kept");
  });

  it("leaves the base language and unknown languages byte for byte", () => {
    expect(localizeActionResult("listProviders", providers, "en")).toBe(providers);
    expect(localizeActionResult("listProviders", providers, "pt")).toBe(providers);
  });

  it("translates connector subtitles by id", () => {
    const entry = MCP_CONNECTOR_CATALOG.find((c) => c.id === "linear");
    const result = localizeActionResult(
      "listMcpConnectorCatalog",
      { connectors: [entry] },
      "de"
    ) as { connectors: Array<{ subtitle: string; title: string }> };
    expect(result.connectors[0]?.subtitle).toBe("Issues, Projekte und Zyklen");
    expect(result.connectors[0]?.title).toBe("Linear");
  });

  it("translates the seeded shared chat summary only while unedited", () => {
    const row = (summary: string) => ({ id: SHARED_CHAT_PROJECT_ID, summary });
    const other = { id: "p1", summary: SHARED_CHAT_SUMMARY };
    const result = localizeActionResult(
      "listProjects",
      {
        projects: [row(SHARED_CHAT_SUMMARY), other],
        designFolders: [],
        records: [row(SHARED_CHAT_SUMMARY)]
      },
      "fr"
    ) as { projects: Array<{ summary: string }>; records: Array<{ summary: string }> };
    expect(result.projects[0]?.summary).toContain("Un chat général");
    expect(result.projects[1]?.summary).toBe(SHARED_CHAT_SUMMARY);
    expect(result.records[0]?.summary).toContain("Un chat général");
    const edited = localizeActionResult(
      "getChatProject",
      { project: row("My own notes") },
      "fr"
    ) as { project: { summary: string } };
    expect(edited.project.summary).toBe("My own notes");
  });
});
