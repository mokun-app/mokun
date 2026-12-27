import { mkdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { getSessionsDir, loadSession, saveSession } from "../../sessions/session-store.js";
import { defaultSettings } from "../../settings/default-settings.js";
import { loadSessionMigrating } from "./session-persist.js";

const previousHome = process.env.HOME;

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-session-migrating-");
  await mkdir(getSessionsDir(), { recursive: true });
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

const ctx = { settings: defaultSettings, workspaceRoot: "/work/demo" };
const source = { url: "https://tides.example/north", title: "North" };

/** A chat whose turn and tool rows are current: only the answer lacks its turn's sources. */
function saveAnswerWithoutSources(id: string): void {
  const step = {
    id: "s1",
    kind: "thinking" as const,
    phase: "completed" as const,
    title: "Thought",
    summary: "compare",
    icon: "tool" as const
  };
  const messages = [
    { id: "u1", role: "user" as const, text: "which tide is higher", createdAt: 1, order: 1 },
    {
      id: "t1",
      role: "tool" as const,
      text: "tide table",
      toolName: "web_fetch",
      toolCallId: "c1",
      createdAt: 2,
      order: 2,
      citations: [source],
      presentation: {
        kind: "tool" as const,
        phase: "completed" as const,
        title: "Read page",
        summary: "tides.example",
        icon: "tool" as const,
        detail: { output: { preview: "tide table", truncated: false } }
      }
    },
    {
      id: "a1",
      role: "assistant" as const,
      text: "North is higher [1].",
      createdAt: 3,
      order: 3,
      turnPresentation: { turnId: "turn-1", startedAt: 1, steps: [step] }
    }
  ];
  saveSession(id, { messages }, defaultSettings, ctx.workspaceRoot);
}

describe("loadSessionMigrating", () => {
  it("returns and persists a change that upgrades no turn or tool row", () => {
    saveAnswerWithoutSources("sources-only");

    const session = loadSessionMigrating(ctx, "sources-only");

    expect(session?.messages[2]).toMatchObject({ citations: [source] });
    expect(loadSession("sources-only")?.messages[2]).toMatchObject({ citations: [source] });
  });

  it("does not rewrite a chat that is already migrated", () => {
    saveAnswerWithoutSources("stable");
    const first = loadSessionMigrating(ctx, "stable");

    const second = loadSessionMigrating(ctx, "stable");

    expect(second?.messages).toEqual(first?.messages);
    expect(second?.updatedAt).toBe(first?.updatedAt);
  });
});
