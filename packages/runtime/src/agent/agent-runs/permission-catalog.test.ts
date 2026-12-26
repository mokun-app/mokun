import { describe, expect, it } from "vitest";

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { buildPermissionCatalog, PERMISSION_FAMILIES } from "./permission-catalog.js";

describe("buildPermissionCatalog", () => {
  const catalog = buildPermissionCatalog({
    servers: ["linear", "notes-app", "offline"],
    tools: [
      { name: "mcp_linear_list_issues", serverId: "linear", readOnly: true },
      { name: "mcp_linear_create_issue", serverId: "linear" },
      { name: "mcp_linear_delete_issue", serverId: "linear", destructiveHint: true },
      { name: "mcp_notes-app_search", serverId: "notes-app", readOnly: true }
    ]
  });

  it("lists every configured server, connected only when it lists tools", () => {
    expect(catalog.servers.map((s) => [s.id, s.connected])).toEqual([
      ["linear", true],
      ["notes-app", true],
      ["offline", false]
    ]);
    expect(catalog.servers[2]!.tools).toEqual([]);
  });

  it("labels each tool for a person and shows the server's claim only where it made one", () => {
    const linear = catalog.servers[0]!;
    expect(linear.label).toBe("Linear");
    expect(linear.tools.map((t) => [t.label, t.hint])).toEqual([
      ["Linear: List issues", "reads"],
      ["Linear: Create issue", undefined],
      ["Linear: Delete issue", "destructive"]
    ]);
  });

  it("offers rules the permission grammar reads back to the same server or tool", () => {
    const linear = catalog.servers[0]!;
    expect(parsePermissionRule(linear.rule, "allow", "session")?.mcpServer).toBe("linear");
    expect(parsePermissionRule(linear.tools[0]!.rule, "allow", "session")?.tools).toEqual([
      "mcp_linear_list_issues"
    ]);
  });

  it("maps builtin families to rules that parse, deletion and commands explicit only", () => {
    for (const family of PERMISSION_FAMILIES) {
      expect(parsePermissionRule(family.rule, "allow", "session")).toBeDefined();
    }
    const byId = Object.fromEntries(catalog.families.map((f) => [f.id, f]));
    expect(byId.files_delete).toMatchObject({
      access: "delete",
      rule: "Delete",
      explicitOnly: true
    });
    expect(byId.shell).toMatchObject({ rule: "Bash", explicitOnly: true });
    expect(byId.files_read?.explicitOnly).toBeUndefined();
  });
});
