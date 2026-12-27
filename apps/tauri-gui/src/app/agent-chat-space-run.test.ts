import { describe, expect, it, vi } from "vitest";
import type { AgentRunRequest, AgentsApi, AgentsResult } from "../application/agents-api.js";
import { belongsToChatSpace, chatSpaceNotice, startRouted } from "./agent-chat-space-run.js";

function ports(options: {
  here?: AgentsResult<string>;
  chat?: AgentsResult<string>;
  reachable?: boolean;
}) {
  const here = vi.fn((_request: AgentRunRequest) =>
    Promise.resolve(options.here ?? { ok: true as const, value: "here-1" })
  );
  const chat = vi.fn((_request: AgentRunRequest) =>
    Promise.resolve(options.chat ?? { ok: true as const, value: "chat-1" })
  );
  return {
    here,
    chat,
    ports: {
      foreground: { run: here } as unknown as AgentsApi,
      background: { run: chat } as unknown as AgentsApi,
      chatSpaceReachable: () => Promise.resolve(options.reachable ?? true)
    }
  };
}

const request: AgentRunRequest = { name: "digest", projectId: "p1", external: true };

describe("where a run starts", () => {
  it("starts in the runtime in front for an agent that belongs there", async () => {
    const { ports: p, here, chat } = ports({});
    const started = await startRouted(
      p,
      request,
      { codeInFront: false, chatSpaceAgent: true },
      "Digest"
    );
    expect(started).toEqual({ kind: "here", sessionId: "here-1" });
    expect(chat).not.toHaveBeenCalled();
    expect(here).toHaveBeenCalledWith(request);
  });

  it("starts a chat-space agent in the background chat runtime while a code project is in front, never in the workspace", async () => {
    const { ports: p, here, chat } = ports({});
    const started = await startRouted(
      p,
      request,
      { codeInFront: true, chatSpaceAgent: true },
      "Digest"
    );
    expect(started).toEqual({ kind: "chatSpace", sessionId: "chat-1" });
    expect(here).not.toHaveBeenCalled();
    expect(chat).toHaveBeenCalledWith(request);
  });

  it("sends a run the runtime in front refuses as wrong_runtime to the chat runtime", async () => {
    const { ports: p, chat } = ports({
      here: { ok: false, error: "no", errorCode: "wrong_runtime" }
    });
    const started = await startRouted(
      p,
      request,
      { codeInFront: true, chatSpaceAgent: false },
      "Digest"
    );
    expect(started).toEqual({ kind: "chatSpace", sessionId: "chat-1" });
    expect(chat).toHaveBeenCalledTimes(1);
  });

  it("says so when no chat runtime can be reached, and starts nothing", async () => {
    const { ports: p, here, chat } = ports({ reachable: false });
    const started = await startRouted(
      p,
      request,
      { codeInFront: true, chatSpaceAgent: true },
      "Digest"
    );
    expect(started.kind).toBe("failed");
    expect(started.kind === "failed" && started.error).toMatch(
      /“Digest” belongs to the chat space/
    );
    expect(here).not.toHaveBeenCalled();
    expect(chat).not.toHaveBeenCalled();
  });

  it("keeps any other refusal as it is, with the facts behind it", async () => {
    const problems = [{ code: "needs_trust", subject: "", text: "Not trusted yet." }];
    const { ports: p, chat } = ports({ here: { ok: false, error: "blocked", problems } });
    const started = await startRouted(
      p,
      request,
      { codeInFront: false, chatSpaceAgent: false },
      "Digest"
    );
    expect(started).toEqual({ kind: "failed", error: "blocked", problems });
    expect(chat).not.toHaveBeenCalled();
  });

  it("words a start in the background, and passes a failure on as it is", () => {
    expect(chatSpaceNotice({ kind: "chatSpace", sessionId: "s" }, "Digest")).toMatch(
      /“Digest” was started in the background/
    );
    expect(chatSpaceNotice({ kind: "failed", error: "nope" }, "Digest")).toBe("nope");
  });
});

describe("belongsToChatSpace", () => {
  it("is true for app-wide agents and agents of a chat project, false for a workspace's own", () => {
    expect(belongsToChatSpace({ source: "user" }, null)).toBe(true);
    expect(belongsToChatSpace({ source: "project", projectId: "p1" }, null)).toBe(true);
    expect(belongsToChatSpace({ source: "project" }, "p1")).toBe(true);
    expect(belongsToChatSpace({ source: "project" }, null)).toBe(false);
    expect(belongsToChatSpace({ source: "project", projectId: "" }, null)).toBe(false);
  });
});
