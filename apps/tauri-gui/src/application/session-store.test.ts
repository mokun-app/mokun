import { describe, expect, it } from "vitest";
import {
  INITIAL_SESSION_STORE,
  catalogReplaced,
  projectDeleted,
  projectsReplaced,
  sessionCreated,
  sessionDeleted,
  sessionFiled,
  sessionForked,
  sessionRenamed,
  sessionSelected,
  splitSessionCatalog
} from "./session-store.js";

function summary(id: string, updatedAt: number, title: string | null = id): unknown {
  return { id, title, updatedAt, messageCount: 3 };
}

describe("catalogReplaced", () => {
  it("keeps the runtime's order (it owns pin/archive order) and drops id-less rows", () => {
    const state = catalogReplaced(INITIAL_SESSION_STORE, [
      { ...(summary("pinned", 1) as object), pinnedAt: 5 },
      summary("new", 300),
      { noId: true },
      summary("old", 100),
      { ...(summary("filed", 900) as object), archivedAt: 2 }
    ]);
    expect(state.sessions.map((s) => s.id)).toEqual(["pinned", "new", "old", "filed"]);
    const { active, archived } = splitSessionCatalog(state.sessions);
    expect(active.map((s) => s.id)).toEqual(["pinned", "new", "old"]);
    expect(archived.map((s) => s.id)).toEqual(["filed"]);
  });

  it("drops garbage filing values (old runtimes send none)", () => {
    const state = catalogReplaced(INITIAL_SESSION_STORE, [
      { ...(summary("a", 1) as object), archivedAt: "x", pinnedAt: -1 }
    ]);
    expect(state.sessions[0]?.archivedAt).toBeUndefined();
    expect(state.sessions[0]?.pinnedAt).toBeUndefined();
  });

  it("decodes a run origin, keeps an unknown kind neutral and drops a malformed one", () => {
    const state = catalogReplaced(INITIAL_SESSION_STORE, [
      {
        ...(summary("run", 2) as object),
        origin: { agent: "digest", trigger: "schedule", scheduledFor: "2026-03-02T07:00:00.000Z" },
        openedAt: "2026-03-02T07:05:00.000Z"
      },
      {
        ...(summary("bad", 1) as object),
        origin: { agent: "digest", trigger: "cron" },
        openedAt: "x"
      },
      { ...(summary("junk", 0) as object), origin: { trigger: "schedule" } }
    ]);
    expect(state.sessions[0]?.origin?.trigger).toBe("schedule");
    expect(state.sessions[0]?.openedAt).toBe("2026-03-02T07:05:00.000Z");
    expect(state.sessions[1]?.origin).toEqual({ agent: "digest", trigger: "unknown" });
    expect(state.sessions[1]?.openedAt).toBe("x");
    expect(state.sessions[2]?.origin).toBeUndefined();
  });

  it("keeps where an imported chat came from and ignores a malformed record", () => {
    const state = catalogReplaced(INITIAL_SESSION_STORE, [
      { ...(summary("kept", 2) as object), importedFrom: { app: "chatgpt", batchId: "b1" } },
      { ...(summary("bad", 1) as object), importedFrom: { app: "chatgpt" } },
      summary("plain", 0)
    ]);
    expect(state.sessions[0]?.importedFrom).toEqual({ app: "chatgpt", batchId: "b1" });
    expect(state.sessions[1]?.importedFrom).toBeUndefined();
    expect(state.sessions[2]?.importedFrom).toBeUndefined();
  });

  it("keeps the dry-run flag of an origin only when it is exactly true", () => {
    const state = catalogReplaced(INITIAL_SESSION_STORE, [
      { ...(summary("dry", 1) as object), origin: { agent: "a", trigger: "test", dryRun: true } },
      { ...(summary("real", 0) as object), origin: { agent: "a", trigger: "test", dryRun: "yes" } }
    ]);
    expect(state.sessions[0]?.origin).toEqual({ agent: "a", trigger: "test", dryRun: true });
    expect(state.sessions[1]?.origin).toEqual({ agent: "a", trigger: "test" });
  });

  it("ignores non-array payloads", () => {
    expect(catalogReplaced(INITIAL_SESSION_STORE, null)).toBe(INITIAL_SESSION_STORE);
  });
});

describe("sessionSelected", () => {
  it("focuses the chat and keeps the reference when it already is", () => {
    let state = catalogReplaced(INITIAL_SESSION_STORE, [summary("a", 1), summary("b", 2)]);
    state = sessionSelected(state, "b");
    expect(state.selectedSessionId).toBe("b");
    expect(sessionSelected(state, "b")).toBe(state);
    expect(sessionSelected(state, "")).toBe(state);
  });

  it("has no browse overlay: the store holds catalog, selection, projects only", () => {
    expect(Object.keys(INITIAL_SESSION_STORE).sort()).toEqual([
      "projects",
      "selectedSessionId",
      "sessions"
    ]);
  });
});

describe("sessionCreated / sessionForked", () => {
  it("create selects the new chat with a provisional row, even with another chat focused", () => {
    let state = sessionSelected(
      catalogReplaced(INITIAL_SESSION_STORE, [summary("running", 5)]),
      "running"
    );
    state = sessionCreated(state, "fresh");
    expect(state.selectedSessionId).toBe("fresh");
    expect(state.sessions[0]?.id).toBe("fresh");
    expect(state.sessions[0]?.title).toBeNull();
    expect(state.sessions.map((s) => s.id)).toContain("running");
  });

  it("fork selects the new session", () => {
    const state = sessionForked(INITIAL_SESSION_STORE, "forked-1");
    expect(state.selectedSessionId).toBe("forked-1");
    expect(state.sessions.some((s) => s.id === "forked-1")).toBe(true);
  });
});

describe("sessionFiled", () => {
  it("moves an archived row to the head of the archived group and back on restore", () => {
    let state = catalogReplaced(INITIAL_SESSION_STORE, [
      { ...(summary("pin", 1) as object), pinnedAt: 3 },
      summary("a", 3),
      summary("b", 2),
      { ...(summary("old-archive", 1) as object), archivedAt: 1 }
    ]);
    state = sessionFiled(state, "a", { archived: true }, 50);
    expect(state.sessions.map((s) => s.id)).toEqual(["pin", "b", "a", "old-archive"]);
    expect(state.sessions.find((s) => s.id === "a")?.archivedAt).toBe(50);
    state = sessionFiled(state, "a", { archived: false });
    expect(state.sessions.map((s) => s.id)).toEqual(["pin", "a", "b", "old-archive"]);
    expect(sessionFiled(state, "ghost", { pinned: true })).toBe(state);
  });

  it("places a newly pinned row among the pinned ones by recency", () => {
    let state = catalogReplaced(INITIAL_SESSION_STORE, [
      { ...(summary("pin", 5) as object), pinnedAt: 1 },
      summary("a", 3),
      summary("b", 2)
    ]);
    state = sessionFiled(state, "b", { pinned: true }, 9);
    expect(state.sessions.map((s) => s.id)).toEqual(["pin", "b", "a"]);
  });

  it("puts a newly pinned row first and a new chat after the pinned ones", () => {
    let state = catalogReplaced(INITIAL_SESSION_STORE, [summary("a", 3), summary("b", 2)]);
    state = sessionFiled(state, "b", { pinned: true }, 9);
    expect(state.sessions.map((s) => s.id)).toEqual(["b", "a"]);
    state = sessionCreated(state, "fresh");
    expect(state.sessions.map((s) => s.id)).toEqual(["b", "fresh", "a"]);
  });
});

describe("sessionRenamed / sessionDeleted", () => {
  it("renames known rows and ignores unknown ids", () => {
    const base = catalogReplaced(INITIAL_SESSION_STORE, [summary("a", 1)]);
    const renamed = sessionRenamed(base, "a", "New title");
    expect(renamed.sessions[0]?.title).toBe("New title");
    expect(sessionRenamed(base, "ghost", "x")).toBe(base);
  });

  it("delete drops the row", () => {
    let state = catalogReplaced(INITIAL_SESSION_STORE, [summary("a", 1), summary("b", 2)]);
    state = sessionDeleted(state, "a");
    expect(state.sessions.map((s) => s.id)).toEqual(["b"]);
  });

  it("delete preserves the selection — snapshot/switch own that truth", () => {
    let state = sessionSelected(
      catalogReplaced(INITIAL_SESSION_STORE, [summary("live", 1)]),
      "live"
    );
    state = sessionDeleted(state, "live");
    expect(state.selectedSessionId).toBe("live");
    expect(state.sessions).toEqual([]);
  });
});

describe("projects", () => {
  it("replaces the project catalog with validated entries", () => {
    const state = projectsReplaced(INITIAL_SESSION_STORE, [
      { id: "p1", name: "One" },
      { id: "p2" },
      { noId: true }
    ]);
    expect(state.projects.map((p) => p.id)).toEqual(["p1"]);
  });

  it("project delete cascades to sessions", () => {
    let state = catalogReplaced(INITIAL_SESSION_STORE, [summary("a", 1), summary("keep", 2)]);
    state = projectsReplaced(state, [{ id: "p1", name: "One" }]);
    state = projectDeleted(state, "p1", ["a"]);
    expect(state.projects).toEqual([]);
    expect(state.sessions.map((s) => s.id)).toEqual(["keep"]);
  });
});
