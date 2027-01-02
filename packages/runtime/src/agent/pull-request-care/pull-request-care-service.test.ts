import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { defaultSettings } from "../../settings/default-settings.js";
import { fileSession, saveSession } from "../../sessions/session-store.js";
import { summarizeCheckRollup, type PullRequestStatus } from "../../tools/git/git-pr-tools.js";
import type { SendComposerOptions } from "../send-composer-options.js";
import { loadPullRequestCare } from "./pull-request-care.js";
import { PullRequestCareService, type PullRequestCareHost } from "./pull-request-care-service.js";
import type { PullRequestLook, PullRequestMemory } from "./pull-request-events.js";

const CHAT = "session_care_1";
const OPTIONS = { fixChecks: true, answerComments: true, pushWithoutAsking: false };

function status(checks: Record<string, string>, state: PullRequestStatus["state"] = "open") {
  return {
    number: 42,
    url: "https://github.com/acme/tiles/pull/42",
    title: "Clamp the zoom",
    state,
    branch: "clamp-zoom",
    checks: summarizeCheckRollup(
      Object.entries(checks).map(([name, conclusion]) => ({ name, conclusion }))
    )
  } satisfies PullRequestStatus;
}

const lookOf = (headSha: string, pr: PullRequestStatus): PullRequestLook => ({
  status: pr,
  headSha,
  mergeable: false,
  comments: [],
  commentIds: []
});

const services: PullRequestCareService[] = [];

function careWorld(first: PullRequestLook) {
  const world = {
    now: first,
    busy: false,
    fails: false,
    sent: [] as Array<{ text: string; options: SendComposerOptions }>,
    notices: [] as unknown[],
    activity: () => {}
  };
  const host: PullRequestCareHost = {
    serves: () => true,
    folderOf: () => "/work/tiles",
    isBusy: () => world.busy,
    openChat: () => ({
      store: {
        applyNotice: (kind: string, args: unknown) => void world.notices.push([kind, args]),
        setState: () => {}
      } as never,
      send: async (text, options) => void world.sent.push({ text, options }),
      release: () => {}
    }),
    onChange: () => {},
    onActivityChange: (listener) => {
      world.activity = listener;
      return () => {};
    },
    look: async (_root, _number, memory) => {
      if (world.fails) throw new Error("offline");
      const empty: PullRequestMemory = { commentIds: [], failedChecks: {}, stuckChecks: [] };
      return { look: world.now, memory: memory ?? empty };
    }
  };
  const start = () => {
    const service = new PullRequestCareService(host);
    services.push(service);
    return service;
  };
  return { world, start };
}

beforeEach(() => {
  vi.stubEnv("HOME", makeTempDirSync("pr-care-"));
  vi.useFakeTimers();
  saveSession(
    CHAT,
    { messages: [{ role: "user", text: "Clamp the zoom", createdAt: 1 }] },
    defaultSettings,
    "/work/tiles"
  );
});

afterEach(() => {
  for (const service of services.splice(0)) service.stop();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("PullRequestCareService", () => {
  it("asks the chat to fix a red check once, and keeps that across a restart", async () => {
    const red = status({ unit: "FAILURE" });
    const { world, start } = careWorld(lookOf("a", red));
    const service = start();
    await service.set(CHAT, red, OPTIONS);
    await vi.advanceTimersByTimeAsync(0);
    expect(world.sent).toHaveLength(1);
    expect(world.sent[0]!.options.pullRequestNews?.items).toEqual([
      { kind: "check_failed", name: "unit" }
    ]);
    service.stop();
    start();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(world.sent).toHaveLength(1);
  });

  it("leaves a working chat alone and catches up once it is idle", async () => {
    const red = status({ unit: "FAILURE" });
    const { world, start } = careWorld(lookOf("a", red));
    world.busy = true;
    await start().set(CHAT, red, OPTIONS);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(world.sent).toEqual([]);
    world.busy = false;
    world.activity();
    await vi.advanceTimersByTimeAsync(0);
    expect(world.sent).toHaveLength(1);
  });

  it("asks the user instead of trying a second time", async () => {
    const red = status({ unit: "FAILURE" });
    const { world, start } = careWorld(lookOf("a", red));
    const service = start();
    await service.set(CHAT, red, OPTIONS);
    await vi.advanceTimersByTimeAsync(0);
    world.now = lookOf("b", red);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(world.sent).toHaveLength(1);
    expect(world.notices).toEqual([
      ["pull_request_care", { number: 42, news: "stuck", checks: "unit" }]
    ]);
    expect(service.view(CHAT)?.stuckChecks).toEqual(["unit"]);
  });

  it("ends with the merge", async () => {
    const { world, start } = careWorld(lookOf("a", status({ unit: "" })));
    const service = start();
    await service.set(CHAT, status({ unit: "" }), OPTIONS);
    world.now = lookOf("a", status({}, "merged"));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(world.notices).toEqual([["pull_request_care", { number: 42, news: "merged" }]]);
    expect(loadPullRequestCare(CHAT)).toBeUndefined();
  });

  it("says so in the chat when the user ends it, and only when there was something to end", async () => {
    const { world, start } = careWorld(lookOf("a", status({ unit: "" })));
    const service = start();
    await service.set(CHAT, status({ unit: "" }), OPTIONS);
    service.end(CHAT);
    service.end(CHAT);
    world.now = lookOf("b", status({ unit: "FAILURE" }));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(world.notices).toEqual([["pull_request_care", { number: 42, news: "stopped" }]]);
    expect(world.sent).toEqual([]);
  });

  it("shows a pull request it cannot reach and goes on when it can", async () => {
    const pending = status({ unit: "" });
    const { world, start } = careWorld(lookOf("a", pending));
    const service = start();
    await service.set(CHAT, pending, OPTIONS);
    world.fails = true;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(service.view(CHAT)?.unreachable).toBe(true);
    world.fails = false;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(service.view(CHAT)?.unreachable).toBeUndefined();
  });

  it("looks after a pull request from a chat without a message yet", async () => {
    const red = status({ unit: "FAILURE" });
    const { world, start } = careWorld(lookOf("a", red));
    const service = start();
    await service.set("session_care_new", red, OPTIONS);
    await vi.advanceTimersByTimeAsync(0);
    expect(world.sent).toHaveLength(1);
    expect(service.view("session_care_new")?.number).toBe(42);
  });

  it("tells the other chats that a pull request is looked after", async () => {
    const pr = status({ unit: "SUCCESS" });
    const { start } = careWorld(lookOf("a", pr));
    const service = start();
    expect(service.lookedAfterElsewhere("other", pr.url)).toBe(false);
    await service.set(CHAT, pr, OPTIONS);
    expect(service.lookedAfterElsewhere("other", pr.url)).toBe(true);
    expect(service.lookedAfterElsewhere("other", `${pr.url}0`)).toBe(false);
    expect(service.lookedAfterElsewhere(CHAT, pr.url)).toBe(false);
    service.end(CHAT);
    expect(service.lookedAfterElsewhere("other", pr.url)).toBe(false);
  });

  it("lets go of an archived chat", async () => {
    const red = status({ unit: "" });
    const { world, start } = careWorld(lookOf("a", red));
    const service = start();
    await service.set(CHAT, red, OPTIONS);
    fileSession(CHAT, { archived: true });
    world.now = lookOf("b", status({ unit: "FAILURE" }));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(world.sent).toEqual([]);
    expect(service.view(CHAT)).toBeNull();
  });
});
