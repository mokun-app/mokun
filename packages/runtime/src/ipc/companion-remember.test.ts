import { describe, expect, it } from "vitest";

import { createIpcActionRouter } from "./action-router.js";

import { companionPathScope } from "./companion-path-scrub.js";
import {
  assertCompanionRememberAllowed,
  translateCompanionAllow,
  translateCompanionResolvePermission
} from "./companion-remember.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

type Ask = Record<string, unknown>;

function depsWith(ask: Ask | undefined, others: Ask[] = []): IpcServerDeps {
  const storeOf = (pendingPermission: Ask | undefined) => ({
    getState: () => ({ pendingPermission })
  });
  return {
    store: storeOf(ask),
    liveSessionStores: () => others.map((other) => storeOf(other))
  } as unknown as IpcServerDeps;
}

const scope = companionPathScope(["/Users/ada/work/atlas"], "/Users/ada");
const ask = (extra: Ask = {}): Ask => ({
  toolCallId: "t1",
  toolName: "Bash",
  reason: "run",
  suggestedPrefixes: ["npm test"],
  rememberPathPrefix: "/Users/ada/work/atlas/build",
  rememberRule: { rule: "Fetch(example.test)", label: "example.test" },
  ...extra
});

describe("translateCompanionResolvePermission", () => {
  it("maps the label the phone read back to the ask's own absolute folder", () => {
    const out = translateCompanionResolvePermission(depsWith(ask()), scope, {
      allowed: true,
      toolCallId: "t1",
      rememberPathPrefix: "build"
    }) as Record<string, unknown>;
    expect(out.rememberPathPrefix).toBe("/Users/ada/work/atlas/build");
  });

  it("drops an absolute path a phone supplies, even the ask's own", () => {
    for (const value of ["/Users/ada/work/atlas/build", "/etc", "atlas/build"]) {
      const out = translateCompanionResolvePermission(depsWith(ask()), scope, {
        allowed: true,
        toolCallId: "t1",
        rememberPathPrefix: value
      }) as Record<string, unknown>;
      expect(out.rememberPathPrefix, value).toBeUndefined();
    }
  });

  it("keeps the offered rule and drops one the ask never offered", () => {
    const offered = translateCompanionResolvePermission(depsWith(ask()), scope, {
      allowed: true,
      toolCallId: "t1",
      rememberRule: "Fetch(example.test)"
    }) as Record<string, unknown>;
    expect(offered.rememberRule).toBe("Fetch(example.test)");
    const other = translateCompanionResolvePermission(depsWith(ask()), scope, {
      allowed: true,
      toolCallId: "t1",
      rememberRule: "Bash"
    }) as Record<string, unknown>;
    expect(other.rememberRule).toBeUndefined();
  });

  it("remembers nothing for a deny, a missing id, a stale id or a safety-flagged ask", () => {
    const remember = { rememberPathPrefix: "build", rememberRule: "Fetch(example.test)" };
    const cases: Array<[IpcServerDeps, Record<string, unknown>]> = [
      [depsWith(ask()), { allowed: false, toolCallId: "t1" }],
      [depsWith(ask()), { allowed: true }],
      [depsWith(ask()), { allowed: true, toolCallId: "gone" }],
      [depsWith(ask({ safetyLevel: "secret_write" })), { allowed: true, toolCallId: "t1" }],
      [depsWith(ask({ dryRun: { argsSummary: "" } })), { allowed: true, toolCallId: "t1" }]
    ];
    for (const [deps, params] of cases) {
      const out = translateCompanionResolvePermission(deps, scope, {
        ...params,
        ...remember
      }) as Record<string, unknown>;
      expect(out.rememberPathPrefix).toBeUndefined();
      expect(out.rememberRule).toBeUndefined();
    }
  });

  it("finds an ask parked in another live chat", () => {
    const out = translateCompanionResolvePermission(depsWith(undefined, [ask()]), scope, {
      allowed: true,
      toolCallId: "t1",
      rememberPathPrefix: "build"
    }) as Record<string, unknown>;
    expect(out.rememberPathPrefix).toBe("/Users/ada/work/atlas/build");
  });
});

describe("translateCompanionAllow", () => {
  it("keeps an answer without a scope for the project of the ask it answers", () => {
    const deps = depsWith(undefined, [ask()]);
    expect(translateCompanionAllow(deps, { prefixes: ["npm test"] })).toEqual({
      prefixes: ["npm test"],
      scope: "project",
      toolCallId: "t1"
    });
  });

  it("lets the phone widen it to every project only by saying so", () => {
    const everywhere = { prefixes: ["npm test"], scope: "global" };
    expect(translateCompanionAllow(depsWith(ask()), everywhere)).toEqual(everywhere);
  });
});

describe("assertCompanionRememberAllowed", () => {
  it("accepts command prefixes the pending ask offers and nothing else", () => {
    const deps = depsWith(ask());
    expect(() =>
      assertCompanionRememberAllowed(deps, "addAllowedCommands", { prefixes: ["npm test"] })
    ).not.toThrow();
    for (const prefixes of [["rm"], ["npm test", "rm"], [], ["npm"]]) {
      expect(() =>
        assertCompanionRememberAllowed(deps, "addAllowedCommands", { prefixes })
      ).toThrow(/pending ask/);
    }
  });

  it("accepts the wide choice only when the ask offered it", () => {
    const deps = depsWith(ask({ programPrefixes: ["npm"] }));
    const answer = (prefixes: string[]) => () =>
      assertCompanionRememberAllowed(deps, "addAllowedCommands", { prefixes });
    expect(answer(["npm"])).not.toThrow();
    expect(answer(["git"])).toThrow(/pending ask/);
  });

  it("offers no prefix for a safety-flagged ask or without any ask", () => {
    for (const deps of [depsWith(ask({ safetyLevel: "destructive" })), depsWith(undefined)]) {
      expect(() =>
        assertCompanionRememberAllowed(deps, "addAllowedCommands", { prefixes: ["npm test"] })
      ).toThrow();
    }
  });

  it("accepts an MCP tool only when the ask is on it and offered no prefixes", () => {
    const mcp = ask({ toolName: "mcp__notes__read", suggestedPrefixes: [] });
    expect(() =>
      assertCompanionRememberAllowed(depsWith(mcp), "allowMcpTools", {
        toolNames: ["mcp__notes__read"]
      })
    ).not.toThrow();
    expect(() =>
      assertCompanionRememberAllowed(depsWith(mcp), "allowMcpTools", {
        toolNames: ["mcp__notes__write"]
      })
    ).toThrow();
    expect(() =>
      assertCompanionRememberAllowed(depsWith(ask()), "allowMcpTools", { toolNames: ["Bash"] })
    ).toThrow();
  });

  it("refuses to remember the MCP tool of a forced ask", () => {
    const forced = ask({ toolName: "mcp__notes__read", suggestedPrefixes: [], forced: true });
    expect(() =>
      assertCompanionRememberAllowed(depsWith(forced), "allowMcpTools", {
        toolNames: ["mcp__notes__read"]
      })
    ).toThrow();
  });

  it("leaves every other method alone", () => {
    expect(() =>
      assertCompanionRememberAllowed(depsWith(undefined), "sendMessage", {})
    ).not.toThrow();
  });
});

describe("through the action router", () => {
  function routerWith(parked: Ask, surface?: "chat" | "code") {
    const seen: unknown[] = [];
    const deps = {
      ...depsWith(parked),
      companionPathRoots: () => ({ roots: ["/Users/ada/work/atlas"], home: "/Users/ada" }),
      ...(surface ? { companionSurface: surface } : {})
    } as unknown as IpcServerDeps;
    const router = createIpcActionRouter(
      {
        deps,
        clientAuthTier: "companion",
        broadcastState: () => {},
        broadcastSessionListUpdated: () => {},
        resolveMemoryWorkspaceHash: (value) => value ?? ""
      },
      [
        {
          name: "capture",
          handle: async (_method, params) => {
            seen.push(params);
            return { handled: true, result: { success: true } };
          }
        }
      ]
    );
    return { router, seen };
  }

  it("hands the processor the ask's own folder for a phone's label", async () => {
    const { router, seen } = routerWith(ask());
    await router.execute("resolvePermission", {
      allowed: true,
      toolCallId: "t1",
      rememberPathPrefix: "build"
    });
    expect(seen).toEqual([
      { allowed: true, toolCallId: "t1", rememberPathPrefix: "/Users/ada/work/atlas/build" }
    ]);
  });

  it("refuses a prefix the ask did not offer before any processor runs", async () => {
    const { router, seen } = routerWith(ask());
    await expect(router.execute("addAllowedCommands", { prefixes: ["rm"] })).rejects.toMatchObject({
      status: 403
    });
    expect(seen).toEqual([]);
    await router.execute("addAllowedCommands", { prefixes: ["npm test"] });
    expect(seen).toHaveLength(1);
  });

  it("refuses an agent method on a code listener's surface", async () => {
    const { router } = routerWith(ask(), "code");
    await expect(router.execute("listAgents", {})).rejects.toMatchObject({ status: 403 });
  });
});
