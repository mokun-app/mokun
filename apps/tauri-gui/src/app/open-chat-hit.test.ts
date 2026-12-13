import { describe, expect, it, vi } from "vitest";
import type { SearchHit } from "../features/search/search-palette-model.js";
import { openChatHit, type OpenChatContext } from "./open-chat-hit.js";

const hit = (projectId: string | undefined): SearchHit => ({
  kind: "chat",
  id: "s1",
  sessionId: "s1",
  title: "Old notes",
  subtitle: "",
  modifiedAt: 0,
  archived: true,
  ...(projectId ? { projectId } : {})
});

function context(overrides: Partial<OpenChatContext> = {}) {
  const base = {
    chatStore: { executeRaw: vi.fn(async () => ({ kind: "ok", result: { success: true } })) },
    inChatTab: true,
    activeProjectId: "garden",
    displayedSessionId: null,
    projects: [
      { id: "garden", name: "Garden", workspaceRoot: "/p/garden" },
      { id: "taxes", name: "Taxes", workspaceRoot: "/p/taxes" }
    ],
    selectSession: vi.fn(async () => {}),
    openChatProject: vi.fn(),
    leave: vi.fn(),
    toChatTab: vi.fn(),
    ...overrides
  };
  return base as unknown as OpenChatContext & {
    selectSession: ReturnType<typeof vi.fn>;
    openChatProject: ReturnType<typeof vi.fn>;
    leave: ReturnType<typeof vi.fn>;
    toChatTab: ReturnType<typeof vi.fn>;
    chatStore: { executeRaw: ReturnType<typeof vi.fn> };
  };
}

describe("openChatHit", () => {
  it("selects a chat of the served project in place", () => {
    const ctx = context();
    openChatHit(ctx, hit("garden"));
    expect(ctx.leave).toHaveBeenCalled();
    expect(ctx.selectSession).toHaveBeenCalledWith("s1");
    expect(ctx.chatStore.executeRaw).not.toHaveBeenCalled();
  });

  it("opens a chat of another chat project through that project", async () => {
    const ctx = context();
    openChatHit(ctx, hit("taxes"));
    await vi.waitFor(() => expect(ctx.openChatProject).toHaveBeenCalledWith("/p/taxes", "Taxes"));
    expect(ctx.chatStore.executeRaw).toHaveBeenCalledWith("openChatProject", {
      projectId: "taxes",
      sessionId: "s1"
    });
    expect(ctx.selectSession).not.toHaveBeenCalled();
  });

  it("opens the project in the Chat tab when another tab shows", () => {
    const ctx = context({ inChatTab: false });
    openChatHit(ctx, hit("taxes"));
    expect(ctx.toChatTab).toHaveBeenCalled();
    expect(ctx.openChatProject).toHaveBeenCalledWith("/p/taxes", "Taxes");
    expect(ctx.chatStore.executeRaw).not.toHaveBeenCalled();
  });
});
