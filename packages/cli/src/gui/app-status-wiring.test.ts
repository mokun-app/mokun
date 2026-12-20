import { describe, expect, it } from "vitest";

import { connectorState, type ConnectorHealth } from "./app-status-wiring.js";
import type { McpServerListEntry } from "./mcp-server-manager.js";

const HEALTH: ConnectorHealth = {
  awaitingSignIn: new Set(["calendar"]),
  failed: (server) => server === "tickets"
};

const server = (name: string, enabled: boolean, connected: boolean) =>
  ({ name, enabled, connected, transport: "stdio" }) as unknown as McpServerListEntry & {
    connected: boolean;
  };

describe("connectorState", () => {
  it("reads off, sign-in, connected, failed and starting in that order", () => {
    expect(connectorState(server("notes", false, true), [], HEALTH)).toBe("off");
    expect(connectorState(server("notes", true, true), ["notes"], HEALTH)).toBe("off");
    expect(connectorState(server("calendar", true, false), [], HEALTH)).toBe("needs_sign_in");
    expect(connectorState(server("notes", true, true), [], HEALTH)).toBe("connected");
    expect(connectorState(server("tickets", true, false), [], HEALTH)).toBe("failed");
    expect(connectorState(server("notes", true, false), [], HEALTH)).toBe("starting");
  });
});
