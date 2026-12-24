import { describe, expect, it } from "vitest";
import {
  editableServerJson,
  mcpProjectState,
  readMcpServer,
  withProjectSwitch,
  type McpServerEntry
} from "./mcp-model.js";

const base: McpServerEntry = { name: "s", transport: "stdio", enabled: true, bundled: false };

describe("mcpProjectState", () => {
  it("an app server follows projectEnabled", () => {
    const row = { ...base, scope: "global", projectEnabled: false };
    expect(mcpProjectState(row)).toMatchObject({ on: false, offInApp: false, editable: false });
    expect(withProjectSwitch(row, true)).toMatchObject({ projectEnabled: true, enabled: true });
  });
  it("an app server switched off in the app is inactive", () => {
    expect(mcpProjectState({ ...base, scope: "global", enabled: false })).toMatchObject({
      on: false,
      offInApp: true
    });
  });
  it("a project's own server flips its own flag and is editable", () => {
    const row = { ...base, scope: "project", enabled: false };
    expect(mcpProjectState(row)).toMatchObject({ on: false, projectOwned: true, editable: true });
    expect(withProjectSwitch(row, true).enabled).toBe(true);
  });
  it("a server read from another tool's file keeps a project switch but no edit", () => {
    const row = readMcpServer({
      name: "c",
      enabled: true,
      scope: "project",
      readOnly: true,
      sourcePath: ".cursor/mcp.json",
      projectEnabled: false
    });
    expect(row?.sourcePath).toBe(".cursor/mcp.json");
    expect(mcpProjectState(row as McpServerEntry)).toMatchObject({
      on: false,
      projectOwned: true,
      editable: false
    });
    expect(withProjectSwitch(row as McpServerEntry, true).projectEnabled).toBe(true);
  });
});

describe("readMcpServer stored values", () => {
  it("keeps the names of env variables and headers, never their values", () => {
    const server = readMcpServer({
      name: "orchard",
      transport: "stdio",
      env: { ORCHARD_TOKEN: "invented-value", ORCHARD_REGION: "north" },
      headers: {}
    })!;
    expect(server.envNames).toEqual(["ORCHARD_TOKEN", "ORCHARD_REGION"]);
    expect(server.headerNames).toBeUndefined();
    expect(JSON.stringify(server)).not.toContain("invented-value");
    expect(editableServerJson(server)).not.toContain("ORCHARD_TOKEN");
  });
});

describe("a server the app holds off", () => {
  it.each(["project", "global"])("reads as off in the app (%s row)", (scope) => {
    const row = readMcpServer({ name: "orchard", enabled: true, scope, offInApp: true })!;
    expect(mcpProjectState(row)).toMatchObject({ on: false, offInApp: true });
  });

  it("is not held off without the flag", () => {
    const row = readMcpServer({ name: "orchard", enabled: true, scope: "project" })!;
    expect(mcpProjectState(row)).toMatchObject({ on: true, offInApp: false });
  });
});
