// One chat runtime, several projects (R8): opening another project is a focus
// change, and every chat stays inside its own project — writes, checkpoints,
// read grants, summary, knowledge, memory scope and peers.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ChatCompletionRequest, saveAllowedPathEntries } from "@mokun/runtime";

import { attachChatProjectReadOnlyPath, createChatProject } from "./chat-project-admin.js";
import { knowledgeRootsOf, narrowKnowledgeSearch } from "./knowledge-roots.js";
import {
  chatScopeSummary,
  projectMemoryScope,
  projectOf,
  projectRootOf
} from "./project-context.js";
import { openInDesign } from "./design-to-chat.js";
import { listFocusedProjectSessions } from "./session-lifecycle.js";
import { sessionMessagingHost } from "./session-messaging-wiring.js";
import { sessionWorkspaceGrants } from "./wire-builtin-tool-executor.js";
import {
  createSessionHostFixture,
  GatedGateway,
  type ScriptedReply,
  type SessionHostFixture,
  userText
} from "./test-support/session-host-fixture.js";

const fixtures: SessionHostFixture[] = [];
afterEach(() => {
  for (const fixture of fixtures.splice(0)) fixture.ctx.sessionHost.shutdown();
  vi.unstubAllEnvs();
});

let escapeTarget = "";

/** `alpha` / `beta` write `<name>.txt` in the chat; `escape` aims at another project. */
const writer = (request: ChatCompletionRequest): ScriptedReply => {
  if (request.messages.some((m) => m.role === "tool")) return { content: "done" };
  const text = userText(request);
  if (text.includes("escape")) {
    return { toolCall: { name: "workspace_create", args: { path: escapeTarget, content: "x" } } };
  }
  const name = text.match(/(alpha|beta)/)?.[1] ?? "x";
  return { toolCall: { name: "workspace_create", args: { path: `${name}.txt`, content: name } } };
};

/** Base names of every file below `root`. */
function written(root: string): string[] {
  return readdirSync(root, { recursive: true }).map((entry) => path.basename(String(entry)));
}

async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 3_000 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect(condition()).toBe(true);
}

/** A chat-mode runtime on the Chat Workspace with two chat projects (Alpha has a document). */
function bootTwoProjects() {
  const fixture = createSessionHostFixture(new GatedGateway(writer));
  fixtures.push(fixture);
  const { ctx } = fixture;
  (ctx as { isChatMode: boolean }).isChatMode = true;
  const alpha = createChatProject(ctx.configDir, { name: "Alpha" });
  const beta = createChatProject(ctx.configDir, { name: "Beta" });
  // Alpha's own context: a read-only folder (knowledge + read grant).
  const alphaContext = path.join(ctx.configDir, "alpha-context");
  mkdirSync(alphaContext, { recursive: true });
  writeFileSync(path.join(alphaContext, "plan.md"), "alpha plan");
  attachChatProjectReadOnlyPath(ctx.configDir, alpha.id, alphaContext);
  return {
    ...fixture,
    alphaRoot: path.resolve(alpha.workspaceRoot),
    betaRoot: path.resolve(beta.workspaceRoot),
    alphaId: alpha.id,
    alphaContext: path.resolve(alphaContext)
  };
}

function open(ctx: SessionHostFixture["ctx"], projectRoot: string, sessionId?: string) {
  const opened = ctx.doOpenChatProject({ projectRoot, ...(sessionId ? { sessionId } : {}) });
  if (!opened.success) throw new Error(opened.error);
  const scope = ctx.sessionHost.get(opened.sessionId);
  if (!scope) throw new Error("not live");
  return scope;
}

describe("one chat runtime, several projects", { timeout: 60_000 }, () => {
  it("opens another project without a restart and writes only into that project", async () => {
    const { ctx, alphaRoot, betaRoot } = bootTwoProjects();

    const chatA = open(ctx, alphaRoot);
    expect(projectRootOf(ctx, chatA)).toBe(alphaRoot);
    await ctx.agentController.sendComposer("alpha task");
    const alphaChat = path.join(alphaRoot, "chats", chatA.sessionId);
    expect(written(alphaChat)).toContain("alpha.txt");

    const chatB = open(ctx, betaRoot);
    expect(chatB.sessionId).not.toBe(chatA.sessionId);
    expect(ctx.sessionId).toBe(chatB.sessionId);
    await ctx.agentController.sendComposer("beta task");
    expect(written(path.join(betaRoot, "chats", chatB.sessionId))).toContain("beta.txt");
    expect(written(alphaRoot)).not.toContain("beta.txt");

    // Checkpoints, controller root and grants are the chat's own project's.
    expect(chatB.checkpointManager.workspaceRoot.startsWith(betaRoot + path.sep)).toBe(true);
    for (const grant of sessionWorkspaceGrants(ctx, chatB)) {
      expect(path.resolve(grant.path).startsWith(alphaRoot)).toBe(false);
    }

    // Back to Alpha: its last chat, not a new one; the listing follows the project.
    const again = open(ctx, alphaRoot);
    expect(again.sessionId).toBe(chatA.sessionId);
    expect(listFocusedProjectSessions(ctx).map((s) => s.id)).toEqual([chatA.sessionId]);

    // A chat id of another project is refused, never focused across projects.
    expect(ctx.doOpenChatProject({ projectRoot: betaRoot, sessionId: chatA.sessionId })).toEqual({
      success: false,
      error: "that conversation belongs to another project"
    });
    expect(ctx.sessionId).toBe(chatA.sessionId);
  });

  it("a write aimed at another project's folder is never made silently", async () => {
    const { ctx, alphaRoot, betaRoot } = bootTwoProjects();
    open(ctx, betaRoot);
    const chatA = open(ctx, alphaRoot);
    escapeTarget = path.join(betaRoot, "library", "stolen.txt");
    let settled = false;
    const run = ctx.agentController.sendComposer("escape now").finally(() => {
      settled = true;
    });
    // Outside every grant of the Alpha chat: the path boundary asks, or the
    // write is kept inside the chat — never made in Beta's folder.
    await until(() => settled || Boolean(chatA.store.getState().pendingPermission));
    expect(existsSync(escapeTarget)).toBe(false);
    if (!settled) chatA.controller.cancel({ silent: true });
    await run.catch(() => {});
    expect(existsSync(escapeTarget)).toBe(false);
    expect(written(betaRoot)).not.toContain("stolen.txt");
  });

  it("summary, read roots, knowledge and memory come from the chat's own project", async () => {
    const { ctx, alphaRoot, betaRoot, alphaContext } = bootTwoProjects();
    const chatA = open(ctx, alphaRoot);
    const chatB = open(ctx, betaRoot);
    await ctx.projects.ready(alphaRoot);
    await ctx.projects.ready(betaRoot);

    expect(chatScopeSummary(ctx, chatA)).toContain("Alpha");
    const summaryB = chatScopeSummary(ctx, chatB) ?? "";
    expect(summaryB).toContain("Beta");
    expect(summaryB).not.toContain(alphaRoot);

    // Alpha's context folder is knowledge and a read grant only for Alpha's chats.
    expect(knowledgeRootsOf(ctx, chatA)).toContain(alphaContext);
    expect(knowledgeRootsOf(ctx, chatB)).not.toContain(alphaContext);
    expect(sessionWorkspaceGrants(ctx, chatA).map((g) => path.resolve(g.path))).toContain(
      alphaContext
    );
    expect(sessionWorkspaceGrants(ctx, chatB).map((g) => path.resolve(g.path))).not.toContain(
      alphaContext
    );
    expect(
      narrowKnowledgeSearch({ pathPrefixes: [alphaContext] }, knowledgeRootsOf(ctx, chatB))
    ).toBeNull();
    expect(narrowKnowledgeSearch(undefined, knowledgeRootsOf(ctx, chatA))?.pathPrefixes).toContain(
      alphaContext
    );

    // Memory: each chat's own project workspace.
    const memoryA = projectMemoryScope(ctx, projectOf(ctx, chatA));
    const memoryB = projectMemoryScope(ctx, projectOf(ctx, chatB));
    expect(memoryA.workspaceHash).not.toBe(memoryB.workspaceHash);
    expect(memoryB.workspaceHashes).not.toContain(memoryA.workspaceHash);
  });

  it("a chat's peers are its own project's chats", () => {
    const { ctx, alphaRoot, betaRoot } = bootTwoProjects();
    const chatA = open(ctx, alphaRoot);
    // Keep Alpha's chat live while Beta is focused.
    const release = ctx.sessionHost.hold(chatA.sessionId);
    const chatB = open(ctx, betaRoot);
    const peersOfB = sessionMessagingHost(ctx, chatB)
      .liveSessions()
      .map((live) => live.state.sessionId);
    expect(peersOfB).toContain(chatB.sessionId);
    expect(peersOfB).not.toContain(chatA.sessionId);
    expect(sessionMessagingHost(ctx, chatB).open(chatA.sessionId)).toBeNull();
    expect(sessionMessagingHost(ctx, chatB).peek(chatA.sessionId)).toBeNull();
    release();
  });

  it("opens a seeded design on the chat that already holds the seeded page", () => {
    const { ctx, alphaRoot } = bootTwoProjects();
    const chatA = open(ctx, alphaRoot);
    const page = path.join(alphaRoot, "chats", chatA.sessionId, "artifacts", "home", "index.html");
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(page, "<title>Home</title>");

    const { project } = openInDesign(ctx.configDir, {
      sessionId: chatA.sessionId,
      projectRoots: [alphaRoot],
      ref: "artifacts/home/index.html"
    });
    const designRoot = path.resolve(project!.workspaceRoot);
    const first = open(ctx, designRoot);

    expect(projectRootOf(ctx, first)).toBe(designRoot);
    expect(
      existsSync(path.join(designRoot, "chats", first.sessionId, "artifacts", "home", "index.html"))
    ).toBe(true);
    // Opening it again keeps that chat; Alpha's own chat is untouched.
    expect(open(ctx, designRoot).sessionId).toBe(first.sessionId);
    expect(first.sessionId).not.toBe(chatA.sessionId);
  });

  it("a code runtime keeps one workspace", () => {
    const fixture = createSessionHostFixture(new GatedGateway(writer));
    fixtures.push(fixture);
    expect(fixture.ctx.doOpenChatProject({ projectRoot: fixture.root })).toEqual({
      success: false,
      error: "a code runtime serves one workspace"
    });
  });

  it("feeds remembered always-allow folders into the grant list", () => {
    const { ctx, alphaRoot } = bootTwoProjects();
    const notes = path.join(ctx.configDir, "user-notes");
    mkdirSync(notes, { recursive: true });
    saveAllowedPathEntries(ctx.configDir, [{ pathPrefix: notes, access: "write" }]);
    const chatA = open(ctx, alphaRoot);
    const grant = sessionWorkspaceGrants(ctx, chatA).find((g) => g.origin === "allowed-write-path");
    expect(grant?.path).toBe(path.resolve(notes));
    expect(grant?.access).toBe("write");
  });

  it("keeps a folder remembered in one project out of the other project's grants", () => {
    const { ctx, alphaRoot, betaRoot } = bootTwoProjects();
    const mine = path.join(ctx.configDir, "alpha-only");
    const everywhere = path.join(ctx.configDir, "older-answer");
    mkdirSync(mine, { recursive: true });
    mkdirSync(everywhere, { recursive: true });
    saveAllowedPathEntries(ctx.configDir, [
      { pathPrefix: mine, access: "write", project: alphaRoot },
      // An answer from before projects were recorded still applies everywhere.
      { pathPrefix: everywhere, access: "write" }
    ]);
    const paths = (root: string) =>
      sessionWorkspaceGrants(ctx, open(ctx, root))
        .filter((g) => g.origin === "allowed-write-path")
        .map((g) => g.path);
    expect(paths(alphaRoot)).toEqual([path.resolve(mine), path.resolve(everywhere)]);
    expect(paths(betaRoot)).toEqual([path.resolve(everywhere)]);
  });
});
