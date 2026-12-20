import { describe, expect, it } from "vitest";
import {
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
