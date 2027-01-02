import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_LEVEL,
  EMPTY_ATTENTION_SNAPSHOT,
  attentionNotifications,
  backgroundAskNotifications,
  readNotificationLevel,
  pullRequestNotifications,
  readPullRequestWaits,
  routeNotifications,
  runEndEvent,
  runEndNotifications,
  shouldPostNotification,
  truncateNotificationBody,
  type AttentionSnapshot,
  type ChatActivityFlags,
  type NotificationEvent,
  type NotificationLevel,
  type RunOutcome
} from "./attention-notifications.js";

// `contracts/notification-levels.json` is the cross-client table: Swift
// `MokunUserNotificationTests` asserts the same cases.
const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/notification-levels.json", import.meta.url), "utf8")
) as {
  levels: NotificationLevel[];
  defaultLevel: NotificationLevel;
  outcomeEvents: Record<string, NotificationEvent | null>;
  cases: {
    name: string;
    event: NotificationEvent;
    level: NotificationLevel;
    appActive: boolean;
    sessionFocused: boolean;
    notify: boolean;
  }[];
};

describe("contracts/notification-levels.json", () => {
  it.each(contract.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    expect(shouldPostNotification(c.event, c.level, c.appActive, c.sessionFocused)).toBe(c.notify);
  });

  it("shares the levels, the default and the outcome events", () => {
    for (const level of contract.levels) expect(readNotificationLevel(level)).toBe(level);
    expect(DEFAULT_NOTIFICATION_LEVEL).toBe(contract.defaultLevel);
    expect(readNotificationLevel("loud")).toBe(contract.defaultLevel);
    for (const [outcome, event] of Object.entries(contract.outcomeEvents)) {
      const row =
        outcome === "released" ? undefined : { ...flags(), outcome: outcome as RunOutcome };
      expect(runEndEvent(row)).toBe(event);
    }
  });
});

function flags(over: Partial<ChatActivityFlags> = {}): ChatActivityFlags {
  return { generating: false, pendingPermission: false, pendingUserInput: false, ...over };
}

const titles = (id: string): string | null => (id === "bg" ? "Refactor auth" : null);

const permission: AttentionSnapshot = {
  ...EMPTY_ATTENTION_SNAPSHOT,
  permissionId: "call-1",
  permissionTitle: "Send input to this command?",
  sessionId: "s1"
};

describe("attentionNotifications", () => {
  it("lists a new permission prompt of the focused chat", () => {
    expect(attentionNotifications(EMPTY_ATTENTION_SNAPSHOT, permission)).toEqual([
      {
        id: "mokun.hitl.permission.call-1",
        title: "Mokun needs you",
        body: "Send input to this command?",
        sessionId: "s1",
        event: "needs_you",
        focused: true
      }
    ]);
  });

  it("does not repeat an unchanged prompt and lists user input with fallback copy", () => {
    expect(attentionNotifications(permission, permission)).toEqual([]);
    const input = { ...permission, userInputId: "q1", userInputQuestion: "  " };
    expect(attentionNotifications(permission, input)).toEqual([
      expect.objectContaining({ id: "mokun.hitl.input.q1", body: "Waiting for your answer" })
    ]);
  });
});

describe("backgroundAskNotifications", () => {
  it("raises attention for a background chat whose row flips to an ask", () => {
    const before = { focused: flags({ generating: true }), bg: flags({ generating: true }) };
    const after = {
      focused: flags({ generating: true }),
      bg: flags({ generating: true, pendingPermission: true })
    };
    expect(backgroundAskNotifications(before, after, "focused", titles)).toEqual([
      {
        id: "mokun.hitl.permission.chat.bg",
        title: "Mokun needs you",
        body: "Refactor auth needs approval",
        sessionId: "bg",
        event: "needs_you",
        focused: false
      }
    ]);
    // Unchanged ask: no repeat. Focused: never twice (its prompt has detail).
    expect(backgroundAskNotifications(after, after, "focused", titles)).toEqual([]);
    expect(backgroundAskNotifications(before, after, "bg", titles)).toEqual([]);
  });

  it("names an unknown chat with a fallback label", () => {
    expect(
      backgroundAskNotifications(
        {},
        { other: flags({ pendingUserInput: true }) },
        "focused",
        titles
      )
    ).toEqual([expect.objectContaining({ body: "A background chat is waiting for your answer" })]);
  });
});

describe("runEndNotifications", () => {
  it("posts per chat on the generating → done edge, titled by the chat", () => {
    const before = { focused: flags({ generating: true }), bg: flags({ generating: true }) };
    expect(
      runEndNotifications(
        before,
        { focused: flags({ outcome: "completed" }), bg: flags({ generating: true }) },
        "focused"
      )
    ).toEqual([
      {
        id: "mokun.run.focused",
        title: "Mokun",
        body: "Response ready.",
        sessionId: "focused",
        event: "run_completed",
        focused: true
      }
    ]);
    // A finished background chat is released: absence after generating is done.
    expect(
      runEndNotifications(before, { focused: flags({ generating: true }) }, "focused", titles)
    ).toEqual([expect.objectContaining({ title: "Refactor auth", event: "run_completed" })]);
  });

  it("reports failures and blocked runs, and stays quiet on a cancel", () => {
    const before = { bg: flags({ generating: true }) };
    expect(
      runEndNotifications(
        before,
        { bg: flags({ phase: "failed", error: "Provider down", outcome: "failed" }) },
        "s1",
        titles
      )
    ).toEqual([
      expect.objectContaining({
        title: "Refactor auth",
        body: "Provider down",
        event: "run_failed"
      })
    ]);
    expect(runEndNotifications(before, { bg: flags({ outcome: "blocked" }) }, "s1")).toEqual([
      expect.objectContaining({
        body: "Stopped before finishing — open the chat to continue.",
        event: "run_failed"
      })
    ]);
    expect(runEndNotifications(before, { bg: flags({ outcome: "cancelled" }) }, "s1")).toEqual([]);
  });

  it("ignores focus moves and steady states", () => {
    const running = { a: flags({ generating: true }), b: flags() };
    expect(runEndNotifications(running, running, "b")).toEqual([]);
    expect(runEndNotifications({ a: flags() }, {}, "a")).toEqual([]);
  });
});

describe("pullRequestNotifications", () => {
  const ready = { s1: flags({ pullRequest: { id: "w1", number: 42, news: "ready" } }) };

  it("posts once per news, as something that needs the user", () => {
    expect(pullRequestNotifications({}, ready, "front", () => "Clamp the zoom")).toEqual([
      {
        id: "mokun.pullRequest.s1",
        title: "Clamp the zoom",
        body: "#42 is ready to merge.",
        sessionId: "s1",
        event: "needs_you",
        focused: false
      }
    ]);
    expect(pullRequestNotifications(ready, ready, "front")).toEqual([]);
  });

  it("names the checks that failed again", () => {
    const waits = { id: "w2", number: 42, news: "stuck", checks: "unit" } as const;
    const [posted] = pullRequestNotifications(ready, { s1: flags({ pullRequest: waits }) }, "s1");
    expect(posted).toMatchObject({ focused: true, body: expect.stringContaining("unit") });
  });

  it("says that the branch conflicts", () => {
    const waits = { id: "w3", number: 42, news: "conflict" } as const;
    expect(readPullRequestWaits(waits)).toEqual(waits);
    const [posted] = pullRequestNotifications(ready, { s1: flags({ pullRequest: waits }) }, "s1");
    expect(posted?.body).toBe("#42 needs you. It conflicts with its base branch.");
  });

  it("reads only well-formed waits", () => {
    expect(readPullRequestWaits({ id: "w1", number: 42, news: "merged" })).toBeNull();
    expect(readPullRequestWaits({ id: "w1", number: 42, news: "ready", checks: 3 })).toEqual({
      id: "w1",
      number: 42,
      news: "ready"
    });
  });
});

describe("routeNotifications", () => {
  it("drops what the level or the focused chat on screen rules out", () => {
    const focusedDone = runEndNotifications(
      { s1: flags({ generating: true }) },
      { s1: flags({ outcome: "completed" }) },
      "s1"
    );
    expect(routeNotifications(focusedDone, "all", true)).toEqual([]);
    expect(routeNotifications(focusedDone, "all", false)).toHaveLength(1);
    expect(routeNotifications(focusedDone, "important", false)).toEqual([]);
  });
});

describe("truncateNotificationBody", () => {
  it("trims and caps at 180 characters with an ellipsis", () => {
    expect(truncateNotificationBody("  hi  ")).toBe("hi");
    const long = truncateNotificationBody("x".repeat(400));
    expect(Array.from(long)).toHaveLength(180);
    expect(long.endsWith("…")).toBe(true);
  });
});
