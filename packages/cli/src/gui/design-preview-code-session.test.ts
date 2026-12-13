import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IpcServer } from "@mokun/runtime";

import {
  buildIpcServerDeps,
  resolvePreviewRoots,
  type BuildIpcServerDepsExtras
} from "./build-ipc-server-deps.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type SessionHostFixture
} from "./test-support/session-host-fixture.js";

const servers: IpcServer[] = [];
const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

function codeRuntime() {
  const fixture = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  fixtures.push(fixture);
  const write = (rel: string, content = "x") => {
    const abs = path.join(fixture.root, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
    return abs;
  };
  return { ...fixture, write };
}

async function startPreview(ctx: GuiRuntimeContext) {
  const server = new IpcServer(buildIpcServerDeps(ctx, {} as BuildIpcServerDepsExtras));
  servers.push(server);
  const port = await server.start();
  return async (sessionId: string, abs: string, query = "view=design") => {
    const route = `/api/artifacts/${sessionId}/@fs${abs.split(path.sep).join("/")}?${query}`;
    const response = await fetch(`http://127.0.0.1:${port}${route}`, {
      headers: { "X-Mokun-Token": server.getAuthToken() }
    });
    return { status: response.status, body: await response.text() };
  };
}

describe("a code session's design preview route", () => {
  it("serves an unsaved session's mockup page and assets, and keeps the repo's hidden files closed", async () => {
    const { ctx, write } = codeRuntime();
    const get = await startPreview(ctx);
    const sessionId = ctx.sessionId;
    const page = write(
      ".mokun/mockups/a/index.html",
      "<html><head><link rel=stylesheet href=styles.css></head><body>Mockup</body></html>"
    );
    const css = write(".mokun/mockups/a/styles.css", "body{margin:0}");
    const source = write("src/app.html", "<p>App</p>");
    const env = write(".env", "KEY=1");
    const git = write(".git/config", "[core]");
    const other = write(".mokun/settings.json", "{}");
    symlinkSync(env, path.join(path.dirname(page), "env.html"));

    const served = await get(sessionId, page);
    expect(served.status).toBe(200);
    expect(served.body).toContain("Mockup");
    expect(served.body).toContain("data-mokun-design-preview");
    expect((await get(sessionId, css, "")).status).toBe(200);
    expect((await get(sessionId, source)).status).toBe(200);

    for (const hidden of [env, git, other, path.join(path.dirname(page), "env.html")]) {
      expect((await get(sessionId, hidden)).status, hidden).toBe(404);
    }
    // A made-up session id is no session: nothing is served for it.
    expect((await get("00000000-0000-4000-8000-000000000000", page)).status).toBe(404);
  });

  it("serves a page the session wrote into its worktree", async () => {
    const { ctx, root, write } = codeRuntime();
    const get = await startPreview(ctx);
    const worktree = path.join(path.dirname(root), "worktrees", "feature");
    ctx.pendingWorktreeBySession.set(ctx.sessionId, {
      repoRoot: root,
      worktreePath: worktree,
      gitBranch: "mokun/feature",
      worktreeSlot: path.relative(root, worktree)
    });
    mkdirSync(path.join(worktree, ".mokun/mockups/b"), { recursive: true });
    const page = path.join(worktree, ".mokun/mockups/b/index.html");
    writeFileSync(page, "<html><body>In the worktree</body></html>");
    write(".mokun/mockups/b/index.html", "<html><body>In the repo</body></html>");

    const served = await get(ctx.sessionId, page);
    expect(served.status).toBe(200);
    expect(served.body).toContain("In the worktree");
  });
});

describe("resolvePreviewRoots", () => {
  const stubs = (isChatMode: boolean) =>
    ({
      isChatMode,
      sessionId: "focused",
      workspaceRoot: "/projects/main",
      pendingWorktreeBySession: new Map(),
      sessionHost: { get: () => undefined },
      unsavedSessions: { peek: () => undefined }
    }) as unknown as GuiRuntimeContext;

  it("never makes a chat runtime's shared workspace a preview root", () => {
    expect(resolvePreviewRoots(stubs(true), "focused")).toEqual([]);
  });

  it("gives the focused code session its workspace, and an unknown id nothing", () => {
    expect(resolvePreviewRoots(stubs(false), "focused")).toEqual([
      "/projects/main",
      "/projects/main"
    ]);
    expect(resolvePreviewRoots(stubs(false), "someone-else")).toEqual([]);
  });
});
