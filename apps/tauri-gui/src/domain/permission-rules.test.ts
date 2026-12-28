import { describe, expect, it } from "vitest";
import {
  EMPTY_PERMISSION_RULES,
  isPermissionRuleRemovable,
  draftDecisions,
  permissionRuleSourceLabel,
  permissionRuleSourceMayGrant,
  readPermissionRules
} from "./permission-rules.js";

describe("readPermissionRules", () => {
  it("reads the runtime PermissionRulesPayload", () => {
    expect(
      readPermissionRules({
        files: [
          {
            path: "/Library/Application Support/Mokun/managed-permissions.json",
            source: "managed",
            exists: false
          },
          { path: "/ws/.claude/settings.json", source: "claude-import", exists: true }
        ],
        editableLayers: [
          { source: "user", path: "/cfg/permissions.json", allowHonored: true },
          { source: "local", path: "/ws/.mokun/permissions.local.json", allowHonored: false },
          { source: "future", path: "/x.json", allowHonored: true },
          { source: "user", path: "" }
        ],
        rules: [
          { raw: "Read(./secrets/**)", decision: "deny", source: "project" },
          { raw: "Bash(npm test:*)", decision: "allow", source: "user" }
        ],
        ignoredAllowRules: ["Bash(rm:*)"],
        defaultMode: "plan",
        errors: ["/ws/.mokun/permissions.json: Unexpected token"]
      })
    ).toEqual({
      files: [
        {
          path: "/Library/Application Support/Mokun/managed-permissions.json",
          source: "managed",
          exists: false
        },
        { path: "/ws/.claude/settings.json", source: "claude-import", exists: true }
      ],
      editableLayers: [
        { source: "user", path: "/cfg/permissions.json", allowHonored: true },
        { source: "local", path: "/ws/.mokun/permissions.local.json", allowHonored: false }
      ],
      rules: [
        { raw: "Read(./secrets/**)", decision: "deny", source: "project" },
        { raw: "Bash(npm test:*)", decision: "allow", source: "user" }
      ],
      ignoredAllowRules: ["Bash(rm:*)"],
      defaultMode: "plan",
      errors: ["/ws/.mokun/permissions.json: Unexpected token"]
    });
  });

  it("reads missing or malformed fields as empty and drops unknown rows", () => {
    expect(readPermissionRules(null)).toEqual(EMPTY_PERMISSION_RULES);
    expect(readPermissionRules([])).toEqual(EMPTY_PERMISSION_RULES);
    expect(
      readPermissionRules({
        files: [
          { path: "/a.json", source: "user" },
          { path: "", source: "user", exists: true },
          { path: "/b.json", source: "future-layer", exists: true },
          "garbage"
        ],
        rules: [
          { raw: "Bash(ls)", decision: "ask", source: "session" },
          { raw: "Bash(x)", decision: "maybe", source: "user" },
          { decision: "deny", source: "user" }
        ],
        ignoredAllowRules: ["Edit", 3],
        defaultMode: "yolo",
        errors: "not a list"
      })
    ).toEqual({
      files: [{ path: "/a.json", source: "user", exists: false }],
      editableLayers: [],
      rules: [{ raw: "Bash(ls)", decision: "ask", source: "session" }],
      ignoredAllowRules: ["Edit"],
      errors: []
    });
  });

  it("marks editable rows and blocks a dead allow rule before sending", () => {
    const view = readPermissionRules({
      editableLayers: [
        { source: "user", path: "/cfg/permissions.json", allowHonored: true },
        { source: "local", path: "/ws/.mokun/permissions.local.json", allowHonored: false }
      ]
    });
    expect(
      isPermissionRuleRemovable(view, { raw: "Bash", decision: "deny", source: "local" })
    ).toBe(true);
    expect(
      isPermissionRuleRemovable(view, { raw: "Bash", decision: "deny", source: "project" })
    ).toBe(false);
    // Only the app can allow, so a project is not offered it.
    expect([...draftDecisions(view, "local")].sort()).toEqual(["ask", "deny"]);
    expect([...draftDecisions(view, "user")].sort()).toEqual(["allow", "ask", "deny"]);
    expect(draftDecisions(view, "project")).toEqual([]);
  });

  it("lets a rule only this computer still holds be removed, from a layer not edited here", () => {
    const view = readPermissionRules({
      rules: [
        { raw: "Bash(rm *)", decision: "deny", source: "project", kept: true },
        { raw: "Bash(curl *)", decision: "ask", source: "claude-import", kept: true },
        { raw: "Write", decision: "deny", source: "project" }
      ],
      editableLayers: []
    });
    expect(view.rules.map((rule) => rule.kept === true)).toEqual([true, true, false]);
    expect(view.rules.map((rule) => isPermissionRuleRemovable(view, rule))).toEqual([
      true,
      true,
      false
    ]);
  });

  it("labels sources and marks only user / managed as granting", () => {
    expect(permissionRuleSourceLabel("claude-import")).toBe("Claude Code");
    expect(permissionRuleSourceMayGrant("managed")).toBe(true);
    expect(permissionRuleSourceMayGrant("user")).toBe(true);
    expect(permissionRuleSourceMayGrant("project")).toBe(false);
    expect(permissionRuleSourceMayGrant("claude-import")).toBe(false);
  });
});
