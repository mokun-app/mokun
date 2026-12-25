import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveSession } from "@mokun/runtime";

import {
  isServableCodeRoot,
  listCodeProjects,
  wakeCodeProject
} from "./companion-code-projects.js";
import { hashWorkspace } from "@mokun/runtime";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function seed(fixture: SessionHostFixture, id: string, root: string): void {
  saveSession(
    id,
    { messages: [{ role: "user", text: "hi", createdAt: 1 }] },
    fixture.ctx.settings,
    root
  );
}

describe("listCodeProjects", () => {
  it("names each repo once by its workspace hash, with liveness and no path", () => {
    const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "x" })));
    fixtures.push(fixture);
    const { ctx, root } = fixture;
    const other = path.join(path.dirname(root), "orbit-notes");
    mkdirSync(other, { recursive: true });
    seed(fixture, "a1", root);
    seed(fixture, "a2", root);
    seed(fixture, "b1", other);
    const chatRoot = path.join(ctx.configDir, "Chat Projects", "Projects", "notes");
    mkdirSync(chatRoot, { recursive: true });
    seed(fixture, "c1", chatRoot);
    const access = { allowCodeChats: () => true } as never;
    const result = listCodeProjects(
      { configDir: ctx.configDir, companionAccess: access },
      (projectId) => projectId === hashWorkspace(other)
    );
    expect(result).toEqual({
      enabled: true,
      projects: [
        { projectId: hashWorkspace(other), name: "orbit-notes", live: true },
        { projectId: hashWorkspace(root), name: "repo", live: false }
      ]
    });
    expect(JSON.stringify(result)).not.toContain(path.dirname(root));
  });

  it("lists the most recently used repo first and leaves out gone repos and Mokun's own data", () => {
    const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "x" })));
    fixtures.push(fixture);
    const { ctx, root } = fixture;
    const fresh = path.join(path.dirname(root), "orbit-notes");
    const gone = path.join(path.dirname(root), "comet-sandbox");
    const ownData = path.join(ctx.configDir, "Companion Workspace");
    for (const folder of [fresh, gone, ownData]) mkdirSync(folder, { recursive: true });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_000);
    seed(fixture, "r1", root);
    vi.setSystemTime(2_000);
    seed(fixture, "g1", gone);
    seed(fixture, "d1", ownData);
    vi.setSystemTime(3_000);
    seed(fixture, "f1", fresh);
    rmSync(gone, { recursive: true, force: true });
    const access = { allowCodeChats: () => true } as never;
    const result = listCodeProjects(
      { configDir: ctx.configDir, companionAccess: access },
      () => false
    );
    expect(result.projects.map((project) => project.name)).toEqual(["orbit-notes", "repo"]);
    expect(isServableCodeRoot(gone, ctx.configDir)).toBe(false);
    expect(isServableCodeRoot(ownData, ctx.configDir)).toBe(false);
    expect(isServableCodeRoot(root, ctx.configDir)).toBe(true);
  });

  it("lists nothing while the Mac's switch is off or on a runtime without companion access", () => {
    const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "x" })));
    fixtures.push(fixture);
    seed(fixture, "a1", fixture.root);
    const off = { allowCodeChats: () => false } as never;
    expect(listCodeProjects({ configDir: fixture.ctx.configDir, companionAccess: off })).toEqual({
      enabled: false,
      projects: []
    });
    expect(
      listCodeProjects({ configDir: fixture.ctx.configDir, companionAccess: undefined })
    ).toEqual({ enabled: false, projects: [] });
  });
});

describe("wakeCodeProject", () => {
  function access(allow: boolean) {
    const queued = new Map<string, { projectId: string; workspace: string; mode: string }>();
    const runtimeWake = {
      enqueue: (request: { projectId: string; workspace: string; mode: string }) =>
        !queued.has(request.projectId) && !!queued.set(request.projectId, request),
      has: (projectId: string) => queued.has(projectId),
      take: async () => [...queued.values()]
    };
    return { runtimeWake, access: { allowCodeChats: () => allow, runtimeWake } as never };
  }

  it("queues the repo root once for a project that is not live and answers waking", async () => {
    const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "x" })));
    fixtures.push(fixture);
    const { ctx, root } = fixture;
    seed(fixture, "a1", root);
    const { runtimeWake, access: companionAccess } = access(true);
    const projectId = hashWorkspace(root);
    const wake = () =>
      wakeCodeProject({ configDir: ctx.configDir, companionAccess }, projectId, () => false);
    expect(wake()).toEqual({ status: "waking" });
    expect(wake()).toEqual({ status: "waking" });
    const queued = await runtimeWake.take();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ projectId, mode: "code" });
    expect(hashWorkspace(queued[0]?.workspace ?? "")).toBe(projectId);
  });

  it("answers live without queueing, unknown for a stranger id and disabled while the switch is off", async () => {
    const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "x" })));
    fixtures.push(fixture);
    const { ctx, root } = fixture;
    seed(fixture, "a1", root);
    const projectId = hashWorkspace(root);
    const on = access(true);
    const context = { configDir: ctx.configDir, companionAccess: on.access };
    expect(wakeCodeProject(context, projectId, () => true)).toEqual({ status: "live" });
    expect(wakeCodeProject(context, "0000000000000000", () => false)).toEqual({
      status: "unknown"
    });
    expect(on.runtimeWake.has(projectId)).toBe(false);
    const off = access(false);
    expect(
      wakeCodeProject(
        { configDir: ctx.configDir, companionAccess: off.access },
        projectId,
        () => false
      )
    ).toEqual({ status: "disabled" });
    expect(off.runtimeWake.has(projectId)).toBe(false);
    expect(
      wakeCodeProject({ configDir: ctx.configDir, companionAccess: undefined }, projectId)
    ).toEqual({ status: "disabled" });
  });
});
