import { afterEach, describe, expect, it, vi } from "vitest";

import { finishSkillInstall } from "./skill-install-wiring.js";

function makeCtx() {
  const calls: string[] = [];
  const ctx = {
    isChatMode: false,
    workspaceRoot: "/workspace",
    skillService: {
      clearCache: vi.fn(() => calls.push("clearCache")),
      discover: vi.fn(() => calls.push("discover"))
    },
    applySkillFilter: vi.fn(() => calls.push("filter")),
    bumpSkillsVersion: vi.fn(() => calls.push("bump"))
  };
  return { ctx, calls };
}

type Ctx = Parameters<typeof finishSkillInstall>[0];

const multiSkillResult = {
  success: true,
  skillId: "alpha",
  installedSkills: [
    { skillId: "alpha", skillName: "Alpha", installPath: "/s/alpha" },
    { skillId: "beta", skillName: "Beta", installPath: "/s/beta" }
  ],
  idCollisions: [{ skillId: "beta", installPath: "/s/beta", existingPath: "/other/beta" }]
};

describe("finishSkillInstall", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("re-discovers, re-applies the skill switch and bumps the clients; every install is available", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { ctx, calls } = makeCtx();
    const out = finishSkillInstall(ctx as unknown as Ctx, multiSkillResult);
    expect(calls).toEqual(["clearCache", "discover", "filter", "bump"]);
    expect(ctx.applySkillFilter).toHaveBeenCalledWith("/workspace");
    expect(out).not.toHaveProperty("idCollisions");
    expect(out.installedSkills).toHaveLength(2);
  });

  it("logs id collisions instead of returning an unrendered IPC field", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { ctx } = makeCtx();
    finishSkillInstall(ctx as unknown as Ctx, multiSkillResult);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain('"beta"');
  });

  it("does nothing but pass the failure through", () => {
    const { ctx, calls } = makeCtx();
    const out = finishSkillInstall(
      ctx as unknown as Ctx,
      { success: false, error: "nope" } as {
        success: boolean;
        error?: string;
      }
    );
    expect(out).toEqual({ success: false, error: "nope" });
    expect(calls).toEqual([]);
  });
});
