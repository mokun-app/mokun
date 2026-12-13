import { describe, expect, it } from "vitest";
import { McpServerHealth, isMcpInfrastructureError } from "./mcp-server-health.js";
import { formatMcpCircuitOpenError } from "./mcp-result.js";

describe("McpServerHealth", () => {
  it("opens the circuit after consecutive failures", () => {
    const health = new McpServerHealth({ openAfterFailures: 3, cooldownMs: 60_000 });
    expect(health.recordFailure("workflow", "timeout").opened).toBe(false);
    expect(health.recordFailure("workflow", "timeout").opened).toBe(false);
    expect(health.isAvailable("workflow")).toBe(true);
    expect(health.recordFailure("workflow", "timeout").opened).toBe(true);
    expect(health.isAvailable("workflow")).toBe(false);
    expect(health.listUnavailable()).toEqual(["workflow"]);
  });

  it("closes on success", () => {
    const health = new McpServerHealth({ openAfterFailures: 1 });
    health.recordFailure("jira", "ECONNREFUSED");
    expect(health.isAvailable("jira")).toBe(false);
    health.recordSuccess("jira");
    expect(health.isAvailable("jira")).toBe(true);
  });
});

describe("McpServerHealth awaiting trust", () => {
  it("stays unavailable past the cooldown until a reset", () => {
    const health = new McpServerHealth({ cooldownMs: 0 });
    health.markAwaitingTrust("gscServer");
    expect(health.listUnavailable()).toEqual(["gscServer"]);
    expect(health.isAvailable("gscServer")).toBe(false);
    health.reset();
    expect(health.listUnavailable()).toEqual([]);
  });
});

describe("McpServerHealth awaiting authorization", () => {
  it("keeps a server whose sign-in was left unfinished aside until a reset or a success", () => {
    const health = new McpServerHealth({ cooldownMs: 0 });
    health.markAwaitingAuthorization("notes-cloud", "OAuth authorization timed out after 300s");
    expect(health.isAvailable("notes-cloud")).toBe(false);
    expect(health.listAwaitingAuthorization()).toEqual(["notes-cloud"]);
    health.recordSuccess("notes-cloud");
    expect(health.listAwaitingAuthorization()).toEqual([]);
    health.markAwaitingAuthorization("notes-cloud", "OAuth authorization was denied or failed");
    health.reset();
    expect(health.listAwaitingAuthorization()).toEqual([]);
  });
});

describe("isMcpInfrastructureError", () => {
  it("detects the circuit-open payload and a call that threw", () => {
    const open = formatMcpCircuitOpenError("workflow", "mcp_workflow_search");
    expect(isMcpInfrastructureError({ content: open }, "mcp_workflow_search")).toBe(true);
    expect(
      isMcpInfrastructureError(
        { content: "[tool mcp_workflow_search execution failed: x]", threw: true },
        "mcp_workflow_search"
      )
    ).toBe(true);
  });

  it("does not read a server's own answer by its words", () => {
    for (const content of [
      "page not found",
      "timed out after 30 days",
      "ECONNREFUSED",
      "not connected"
    ]) {
      expect(isMcpInfrastructureError({ content }, "mcp_workflow_search")).toBe(false);
    }
    expect(isMcpInfrastructureError({ content: "x", threw: true }, "workspace_read")).toBe(false);
  });
});

describe("McpServerHealth failures", () => {
  it("reports broken servers but not those waiting for the user", () => {
    const health = new McpServerHealth();
    health.markUnreachable("weather-demo", "spawn weather-demo-bin ENOENT");
    health.markAwaitingTrust("repo-demo");
    health.markAwaitingAuthorization("signin-demo", "sign-in unfinished");
    expect(health.listFailures()).toEqual([
      { serverId: "weather-demo", error: "spawn weather-demo-bin ENOENT" }
    ]);
    health.reset("repo-demo");
    health.markUnreachable("repo-demo", "bad path");
    expect(health.listFailures().map((f) => f.serverId)).toEqual(["repo-demo", "weather-demo"]);
  });

  it("keeps a server that never connected listed after its circuit half-opens", () => {
    const health = new McpServerHealth({ cooldownMs: 0 });
    health.markUnreachable("weather-demo", "spawn weather-demo-bin ENOENT");
    expect(health.isAvailable("weather-demo")).toBe(true);
    expect(health.listFailures()).toEqual([
      { serverId: "weather-demo", error: "spawn weather-demo-bin ENOENT" }
    ]);
    health.recordSuccess("weather-demo");
    expect(health.listFailures()).toEqual([]);
  });
});
