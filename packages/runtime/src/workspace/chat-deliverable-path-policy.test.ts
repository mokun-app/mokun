import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isChatReservedWritePath,
  resolveChatDeliverableWritePath,
  shouldRedirectChatDeliverablePath,
  suggestChatArtifactPath
} from "./chat-deliverable-path-policy.js";
import { chatDeliverableScope } from "./chat-session-layout.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const SESSION = "abc-123";

describe("chat-deliverable-path-policy", () => {
  const scope = chatDeliverableScope(SESSION)!;

  it("reserves artifacts/, skill_output/, uploads/, .mokun/", () => {
    expect(isChatReservedWritePath("artifacts/demo/x.html")).toBe(true);
    expect(isChatReservedWritePath("skill_output/_src.html")).toBe(true);
    expect(isChatReservedWritePath("uploads/a.pdf")).toBe(true);
    expect(isChatReservedWritePath(".mokun/research/notes.md")).toBe(true);
    expect(isChatReservedWritePath("mokun-chat/index.html")).toBe(false);
    expect(isChatReservedWritePath("marketing-saas/design-demos/x.html")).toBe(false);
  });

  it("suggests artifacts/ while preserving relative layout", () => {
    expect(suggestChatArtifactPath("mokun-chat/index.html")).toBe(
      "artifacts/mokun-chat/index.html"
    );
    expect(suggestChatArtifactPath("notes/brief.md")).toBe("artifacts/notes/brief.md");
    expect(suggestChatArtifactPath("artifacts/already.html")).toBe("artifacts/already.html");
  });

  it("redirects off-scope creates when chat deliverable scope is active", () => {
    expect(
      shouldRedirectChatDeliverablePath("mokun-chat/deck.html", {
        deliverableScope: scope
      })
    ).toBe(true);
    const resolved = resolveChatDeliverableWritePath("mokun-chat/deck.html", {
      deliverableScope: scope
    });
    expect(resolved).toEqual({
      path: "artifacts/mokun-chat/deck.html",
      redirected: true,
      from: "mokun-chat/deck.html",
      via: "artifacts"
    });
  });

  it("does not redirect in code mode, under reserved roots, or when a skill owns output", () => {
    expect(shouldRedirectChatDeliverablePath("mokun-chat/x.html", { deliverableScope: null })).toBe(
      false
    );
    expect(shouldRedirectChatDeliverablePath("artifacts/x.html", { deliverableScope: scope })).toBe(
      false
    );
    // Absolute paths outside the session root are a write grant (project
    // library) or a sandbox refusal — never re-rooted under artifacts/.
    expect(
      shouldRedirectChatDeliverablePath("/projects/p/library/dash/dash.html", {
        deliverableScope: scope,
        workspaceRoot: "/projects/p/chats/abc-123"
      })
    ).toBe(false);
    expect(
      shouldRedirectChatDeliverablePath("mokun-chat/x.html", {
        deliverableScope: scope,
        skillOwnsOutput: true
      })
    ).toBe(false);
  });

  it("leaves existing off-scope files editable", () => {
    const ws = makeTempDirSync("mokun-chat-redirect-");
    try {
      const existing = path.join(ws, "legacy-note.md");
      fs.writeFileSync(existing, "keep");
      expect(
        shouldRedirectChatDeliverablePath("legacy-note.md", {
          deliverableScope: scope,
          workspaceRoot: ws
        })
      ).toBe(false);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it("relativizes absolute-under-root writes instead of nesting Users/…", () => {
    const ws = "/Users/dev/ProjectWorkspace";
    const resolved = resolveChatDeliverableWritePath(`${ws}/prisma/schema-new.prisma`, {
      deliverableScope: null,
      workspaceRoot: ws
    });
    expect(resolved).toEqual({
      path: "prisma/schema-new.prisma",
      redirected: false
    });
    expect(resolved.path.startsWith("Users/")).toBe(false);
  });

  it("maps unreserved relative writes into the working folder instead of artifacts/", () => {
    const folder = "/Users/dev/Inbox";
    const resolved = resolveChatDeliverableWritePath("notes.md", {
      deliverableScope: scope,
      workingFolder: folder
    });
    expect(resolved).toEqual({
      path: path.join(folder, "notes.md"),
      redirected: true,
      from: "notes.md",
      via: "working-folder"
    });
    expect(
      shouldRedirectChatDeliverablePath("notes.md", {
        deliverableScope: scope,
        workingFolder: folder
      })
    ).toBe(false);
  });

  it("leaves reserved artifacts/ writes on the artifact tree even with a working folder", () => {
    const resolved = resolveChatDeliverableWritePath("artifacts/report.html", {
      deliverableScope: scope,
      workingFolder: "/Users/dev/Inbox"
    });
    expect(resolved.redirected).toBe(false);
    expect(resolved.path).toBe("artifacts/report.html");
  });
});
