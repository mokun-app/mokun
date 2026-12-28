// An "always" from the answer to the list that shows it, and back out of the open chats.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  loadAllowedCommands,
  saveAllowedPathEntries,
  saveMcpAllowedTools,
  type StandingGrant
} from "@mokun/runtime";

import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { createSettingsUpdater } from "./settings-apply.js";
import { permissionDeps } from "./wire-agent-controller-deps.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

function setup() {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  ctx.settings = { ...ctx.settings, projectKnowledgeEnabled: false };
  ctx.persistProjectSettingsOrThrow = vi.fn();
  ctx.mcpStacks = { ...ctx.mcpStacks, reload: async () => {} } as never;
  ctx.projectKnowledgeIndex = undefined;
  ctx.projectKnowledgeFreshness = undefined;
  ctx.webSearchOptionsFromSettings = () => ({}) as never;
  ctx.docsyncController = { toggleEnabled: () => {} } as never;
  ctx.skillService = { setEnabled: () => {} } as never;
  const host = new Proxy(ctx, {
    get: (target, key, receiver) =>
      key in target ? Reflect.get(target, key, receiver) : () => undefined
  });
  const deps = settingsIpcDeps(host, createSettingsUpdater(host));
  const [scope] = ctx.sessionHost.liveScopes();
  const asked = () => permissionDeps(ctx, scope!, ctx.workspaceRoot).getPermissionAskContext!();
  const otherProject = path.join(ctx.configDir, "Chat Projects", "Projects", "harbour-log");
  mkdirSync(otherProject, { recursive: true });
  return { ctx, scope: scope!, deps, grants: deps.standingGrants!, asked, otherProject };
}

const values = (grants: StandingGrant[]) =>
  grants.filter((grant) => !grant.shipped).map((grant) => grant.value);

describe("standing grants", () => {
  it("counts a command in the project it was allowed in and in no other", () => {
    const { ctx, grants, asked, otherProject } = setup();
    grants.allowInProject(otherProject, ["npm test"]);
    expect(asked().allowedCommands).not.toContain("npm test");
    grants.allowInProject(ctx.workspaceRoot, ["npm test", "cat"]);
    expect(asked().allowedCommands).toContain("npm test");
    expect(asked().shippedEverywhere).toEqual(["cat"]);
    expect(loadAllowedCommands(ctx.configDir)).not.toContain("npm test");
  });

  it("lists a project's own grants newest first, and how many apply from the app", async () => {
    const { ctx, deps, grants } = setup();
    const project = ctx.workspaceRoot;
    await deps.changeSettings!((current) => ({
      ...current,
      allowedCommands: [...current.allowedCommands, "npm run"]
    }));
    grants.allowInProject(project, ["make lint", "npm run build"]);
    saveAllowedPathEntries(ctx.configDir, [
      { pathPrefix: "/data/exports", access: "write", project },
      { pathPrefix: "/data/shared", access: "read" }
    ]);
    expect(grants.list(project)).toEqual({
      grants: [
        { kind: "command", value: "npm run build", cleanup: "covered", coveredBy: "npm run" },
        { kind: "command", value: "make lint" },
        { kind: "folder", value: "/data/exports", access: "write" }
      ],
      everywhere: 2
    });
  });

  it("takes every kind of app grant back where it is stored", async () => {
    const { ctx, deps, grants, asked } = setup();
    await deps.changeSettings!((current) => ({
      ...current,
      allowedCommands: [...current.allowedCommands, "make lint"]
    }));
    deps.allowShippedEverywhere!(["cat"]);
    saveMcpAllowedTools(ctx.configDir, ["mcp_ledger_post_entry"]);
    saveAllowedPathEntries(ctx.configDir, [{ pathPrefix: "/data/shared", access: "read" }]);
    const listed = grants.list(undefined).grants.filter((grant) => !grant.shipped);
    expect(values(listed)).toEqual(["make lint", "cat", "/data/shared", "mcp_ledger_post_entry"]);

    await grants.revoke(undefined, listed);
    expect(values(grants.list(undefined).grants)).toEqual([]);
    expect(asked().allowedCommands).toContain("cat");
    expect(asked().shippedEverywhere).toEqual([]);

    await grants.revoke(undefined, [{ kind: "command", value: "cat", shipped: true }]);
    expect(asked().allowedCommands).not.toContain("cat");
  });

  it("closes a sandbox widening in the chats that are open", async () => {
    const { ctx, scope, grants } = setup();
    const withdraw = vi.spyOn(scope.shellGrants, "withdraw");
    await grants.revoke(ctx.workspaceRoot, [{ kind: "host", value: "api.weather.example" }]);
    expect(withdraw).toHaveBeenCalledWith({
      hosts: ["api.weather.example"],
      credentialFiles: []
    });
  });

  it("finds the project by the ask that is answered, never by a stale one", () => {
    const { scope, ctx, grants } = setup();
    expect(() => grants.projectOf({ scope: "project", toolCallId: "gone" })).toThrow(/no longer/);
    scope.store.setState((state) => ({
      ...state,
      pendingPermission: {
        toolCallId: "call-7",
        toolName: "shell_exec",
        reason: "",
        resolve: () => {}
      }
    }));
    expect(grants.projectOf({ scope: "project", toolCallId: "call-7" })).toBe(ctx.workspaceRoot);
    expect(grants.projectOf({})).toBeUndefined();
  });
});
