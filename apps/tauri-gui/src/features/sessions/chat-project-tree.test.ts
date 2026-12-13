import { activityFixture } from "../../test/fixtures/session-activity.js";
import { describe, expect, it } from "vitest";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import {
  buildChatProjectTree,
  chatProjectAttention,
  projectIdContaining,
  projectIdOfSession,
  projectToFollow,
  sessionInTree,
  visibleChats,
  visibleProjects
} from "./chat-project-tree.js";

const NOW = new Date(2026, 10, 19, 12, 0, 0);
const HOUR = 3_600_000;

const shared: ChatProjectSummary = {
  id: "default-chat",
  name: "Mokun Chat",
  workspaceRoot: "/data/Chat Workspace",
  isSharedChatSpace: true
};

function project(id: string, extra: Partial<ChatProjectSummary> = {}): ChatProjectSummary {
  return { id, name: id, workspaceRoot: `/data/projects/${id}`, ...extra };
}

function chat(
  id: string,
  projectId: string | undefined,
  extra: Partial<SessionSummary> = {}
): SessionSummary {
  return {
    id,
    title: id,
    updatedAt: NOW.getTime() - HOUR,
    ...(projectId ? { projectId } : {}),
    ...extra
  };
}

const idle = activityFixture;

describe("buildChatProjectTree", () => {
  it("groups rows by project and keeps the shared space out of the project rows", () => {
    const tree = buildChatProjectTree(
      [chat("a", "garden"), chat("b", "default-chat"), chat("c", "garden"), chat("d", "kitchen")],
      [shared, project("garden"), project("kitchen")]
    );
    expect(tree.projects.map((node) => node.project.id)).toEqual(["garden", "kitchen"]);
    expect(tree.projects[0]?.sessions.map((row) => row.id)).toEqual(["a", "c"]);
    expect(tree.shared.map((row) => row.id)).toEqual(["b"]);
  });

  it("leaves out an archived project even while the catalog still carries its chats", () => {
    const tree = buildChatProjectTree(
      [chat("a", "garden"), chat("b", "kitchen")],
      [shared, project("garden")],
      new Set(["kitchen"])
    );
    // The chats of an archived project would otherwise bring the project back from their rows.
    expect(tree.projects.map((node) => node.project.id)).toEqual(["garden"]);
  });

  it("lists the projects in the runtime's order, whatever their recency", () => {
    const tree = buildChatProjectTree(
      [
        chat("a", "second", { updatedAt: NOW.getTime() - HOUR }),
        chat("b", "first", { updatedAt: NOW.getTime() - 9 * HOUR })
      ],
      [shared, project("first", { pinned: true }), project("second"), project("empty")]
    );
    expect(tree.projects.map((node) => node.project.id)).toEqual(["first", "second", "empty"]);
  });

  it("keeps the runtime's order of chats inside a project", () => {
    const tree = buildChatProjectTree(
      [
        chat("pinned", "garden", { pinnedAt: 1 }),
        chat("newer", "garden", { updatedAt: NOW.getTime() - HOUR }),
        chat("older", "garden", { updatedAt: NOW.getTime() - 2 * HOUR })
      ],
      [shared, project("garden")]
    );
    expect(tree.projects[0]?.sessions.map((row) => row.id)).toEqual(["pinned", "newer", "older"]);
  });

  it("counts archived chats of every project without listing them", () => {
    const tree = buildChatProjectTree(
      [
        chat("a", "garden"),
        chat("x", "garden", { archivedAt: 5 }),
        chat("y", "default-chat", { archivedAt: 6 }),
        chat("z", "kitchen", { archivedAt: 7 })
      ],
      [shared, project("garden"), project("kitchen")]
    );
    expect(tree.archivedCount).toBe(3);
    expect(tree.projects.flatMap((node) => node.sessions).map((row) => row.id)).toEqual(["a"]);
    expect(tree.shared).toEqual([]);
  });

  it("mints no row for a project the index does not list, even when the row names it", () => {
    const tree = buildChatProjectTree(
      [
        chat("a", "newcomer", {
          projectName: "Newcomer",
          workspaceRoot: "/data/projects/newcomer",
          projectColor: "teal",
          projectPinned: true
        }),
        chat("b", "garden")
      ],
      [shared, project("garden")]
    );
    expect(tree.projects.map((node) => node.project.id)).toEqual(["garden"]);
    expect(sessionInTree(tree, "a")).toBeNull();
    expect(tree.shared).toEqual([]);
  });

  it("finds the project by folder when a row carries no project id, and shares a row without folder", () => {
    const tree = buildChatProjectTree(
      [
        chat("a", undefined, { workspaceRoot: "/data/projects/garden/" }),
        chat("b", undefined),
        chat("c", undefined, { workspaceRoot: "/somewhere/else" })
      ],
      [shared, project("garden")]
    );
    expect(tree.projects[0]?.sessions.map((row) => row.id)).toEqual(["a"]);
    expect(tree.shared).toHaveLength(1);
    expect(sessionInTree(tree, "c")).toBeNull();
  });

  it("leaves design projects out", () => {
    const tree = buildChatProjectTree(
      [chat("a", "layout")],
      [shared, project("layout", { design: {} as never })]
    );
    expect(tree.projects.map((node) => node.project.id)).not.toContain("layout");
  });

  it("lists the shared chats as one run, a pinned one first, the rest in the given order", () => {
    const tree = buildChatProjectTree(
      [
        chat("t", "default-chat", { updatedAt: NOW.getTime() - HOUR }),
        chat("p", "default-chat", { pinnedAt: 3 }),
        chat("o", "default-chat", { updatedAt: NOW.getTime() - 40 * 24 * HOUR })
      ],
      [shared]
    );
    expect(tree.shared.map((row) => row.id)).toEqual(["p", "t", "o"]);
  });
});

describe("lookups", () => {
  const tree = buildChatProjectTree(
    [chat("a", "garden"), chat("b", "default-chat")],
    [shared, project("garden")]
  );

  it("finds the project holding a chat, the shared space included", () => {
    expect(projectIdContaining(tree, "a")).toBe("garden");
    expect(projectIdContaining(tree, "b")).toBe("default-chat");
    expect(projectIdContaining(tree, "ghost")).toBeNull();
    expect(projectIdContaining(tree, null)).toBeNull();
  });

  it("reads a row's project id, else its folder, else the shared space", () => {
    const byRoot = new Map([["/data/projects/garden", "garden"]]);
    expect(projectIdOfSession(chat("a", "kitchen"), byRoot)).toBe("kitchen");
    expect(
      projectIdOfSession(chat("a", undefined, { workspaceRoot: "/data/projects/garden" }), byRoot)
    ).toBe("garden");
    expect(projectIdOfSession(chat("a", undefined), byRoot)).toBe("default-chat");
  });
});

describe("cut-offs", () => {
  const many = Array.from({ length: 8 }, (_, index) => project(`p${index}`));
  const tree = buildChatProjectTree(
    many.map((entry, index) =>
      chat(`c${index}`, entry.id, { updatedAt: NOW.getTime() - index * HOUR })
    ),
    [shared, ...many]
  );

  it("shows the first five projects and counts the rest", () => {
    const cut = visibleProjects(tree, { showsAll: false, openProjectId: null });
    expect(cut.visible.map((node) => node.project.id)).toEqual(["p0", "p1", "p2", "p3", "p4"]);
    expect(cut.hidden).toBe(3);
  });

  it("never hides the open chat's project behind Show more", () => {
    const cut = visibleProjects(tree, { showsAll: false, openProjectId: "p6" });
    expect(cut.visible.map((node) => node.project.id)).toEqual([
      "p0",
      "p1",
      "p2",
      "p3",
      "p4",
      "p6"
    ]);
    expect(cut.hidden).toBe(2);
  });

  it("shows every project once Show more was taken, and with five or fewer", () => {
    expect(visibleProjects(tree, { showsAll: true, openProjectId: null })).toMatchObject({
      hidden: 0
    });
    expect(visibleProjects(tree, { showsAll: true, openProjectId: null }).visible).toHaveLength(8);
    const few = buildChatProjectTree([], [shared, project("a"), project("b")]);
    expect(visibleProjects(few, { showsAll: false, openProjectId: null }).hidden).toBe(0);
  });

  it("cuts a project's chats at eight and keeps the open chat in view", () => {
    const rows = Array.from({ length: 11 }, (_, index) => chat(`s${index}`, "garden"));
    const plain = visibleChats(rows, { showsAll: false, openSessionId: null });
    expect(plain.visible).toHaveLength(8);
    expect(plain.hidden).toBe(3);
    const open = visibleChats(rows, { showsAll: false, openSessionId: "s10" });
    expect(open.visible.map((row) => row.id)).toEqual([
      "s0",
      "s1",
      "s2",
      "s3",
      "s4",
      "s5",
      "s6",
      "s7",
      "s10"
    ]);
    expect(open.hidden).toBe(2);
    expect(visibleChats(rows, { showsAll: true, openSessionId: null }).visible).toHaveLength(11);
    expect(visibleChats(rows.slice(0, 8), { showsAll: false, openSessionId: null }).hidden).toBe(0);
  });
});

describe("chatProjectAttention", () => {
  const rows = ["a", "b", "c", "d", "e", "f"].map((id) => chat(id, "garden"));

  it("counts chats that need the user, chats that run, and an unseen result", () => {
    const attention = chatProjectAttention(
      rows,
      {
        a: idle({ pendingPermission: true }),
        b: idle({ pendingUserInput: true }),
        c: idle({ generating: true }),
        d: idle({ generating: true }),
        e: idle({ phase: "failed", error: "boom" }),
        f: idle({ done: true })
      },
      null
    );
    expect(attention).toEqual({ needsYou: 2, running: 2, hasUnseenResult: true });
  });

  it("does not count the open chat's finished run as unseen, and is quiet without activity", () => {
    expect(chatProjectAttention(rows, { f: idle({ done: true }) }, "f").hasUnseenResult).toBe(
      false
    );
    expect(chatProjectAttention(rows, {}, null)).toEqual({
      needsYou: 0,
      running: 0,
      hasUnseenResult: false
    });
  });

  it("counts a resubmitted chat as running while its last failure notice is still shipped", () => {
    const attention = chatProjectAttention(
      [chat("a", "garden")],
      { a: idle({ phase: "failed", error: "boom", generating: true }) },
      null
    );
    expect(attention).toEqual({ needsYou: 0, running: 1, hasUnseenResult: false });
  });

  it("ranks an ask above running above an error for one chat, as the chat row does", () => {
    const attention = chatProjectAttention(
      [chat("a", "garden")],
      { a: idle({ pendingPermission: true, generating: true, error: "x" }) },
      null
    );
    expect(attention).toEqual({ needsYou: 1, running: 0, hasUnseenResult: false });
  });
});

describe("projectToFollow", () => {
  const projects = [shared, project("garden"), project("layout", { design: {} as never })];

  it("names the open chat's project when another one is served", () => {
    expect(projectToFollow(chat("a", "garden"), projects, shared.workspaceRoot ?? "")?.id).toBe(
      "garden"
    );
  });

  it("stays quiet when that project is served, unknown, a design, or the row has none yet", () => {
    expect(projectToFollow(chat("a", "garden"), projects, "/data/projects/garden/")).toBeNull();
    expect(projectToFollow(chat("a", "ghost"), projects, "/x")).toBeNull();
    expect(projectToFollow(chat("a", "layout"), projects, "/x")).toBeNull();
    expect(projectToFollow(chat("a", undefined), projects, "/x")).toBeNull();
    expect(projectToFollow(null, projects, "/x")).toBeNull();
  });
});
