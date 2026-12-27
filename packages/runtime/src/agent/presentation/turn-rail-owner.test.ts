/** One rail per turn: stored chats with rails on several assistant rows fold into one. */
import { mkdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { defaultSettings } from "../../settings/default-settings.js";
import { restoreSessionMessages } from "../../sessions/session-restore.js";
import {
  getSessionsDir,
  loadRestoredSessionMessagePage,
  loadRestoredSessionMessages,
  loadSession,
  saveSession
} from "../../sessions/session-store.js";
import { toFullProviderHistoryMessages, toProviderHistoryMessages } from "../history-utils.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";
import { listUserTurnSpans, reconstructToolStep } from "./turn-presentation-reconstruct.js";

let order = 0;
function row(role: StoreMessage["role"], extra: Partial<StoreMessage>, text = ""): StoreMessage {
  order += 1;
  return { id: `m${order}`, order, createdAt: 1_700_000_000_000 + order, role, text, ...extra };
}

const user = () => row("user", {}, "compare the tide tables");

function calls(callId: string, text = ""): StoreMessage {
  const fn = { name: "read_file", arguments: JSON.stringify({ path: `${callId}.csv` }) };
  return row("assistant", { toolCalls: [{ id: callId, type: "function", function: fn }] }, text);
}

function toolRow(callId: string): StoreMessage {
  const presentation = buildToolPresentation({
    toolName: "read_file",
    args: { path: `${callId}.csv` },
    phase: "completed"
  });
  return row("tool", { toolName: "read_file", toolCallId: callId, presentation }, "tide table");
}

/** The steps a rail written at this point lists for `rows`. */
const stepsOf = (rows: StoreMessage[]) => rows.flatMap((r) => reconstructToolStep(r) ?? []);

function answer(text: string, steps?: TurnStepSnapshot[]): StoreMessage {
  const id = `turn_${order}`;
  return row(
    "assistant",
    steps?.length ? { turnPresentation: { turnId: id, startedAt: 1, steps } } : {},
    text
  );
}

/** Two answers the run went on past, each with the rail as it stood, then the final one. */
function cumulativeTurn(): StoreMessage[] {
  const first = [calls("c1"), toolRow("c1")];
  const early = answer("North so far.", stepsOf(first));
  const second = [calls("c2"), toolRow("c2")];
  return [
    user(),
    ...first,
    early,
    ...second,
    answer("North is higher.", stepsOf([...first, ...second]))
  ];
}

const railRows = (messages: StoreMessage[]) =>
  messages.filter((message) => message.turnPresentation?.steps.length);
const allSteps = (messages: StoreMessage[]) =>
  railRows(messages).flatMap((message) => message.turnPresentation!.steps);
const visibleCalls = (steps: TurnStepSnapshot[]) =>
  new Set(
    steps
      .filter((step) => step.kind === "tool")
      .map((step) => `${step.toolCallId} ${step.phase} ${step.title}`)
  );
const history = (messages: StoreMessage[]) => [
  toFullProviderHistoryMessages({ messages } as never),
  toProviderHistoryMessages({ messages } as never, Number.MAX_SAFE_INTEGER)
];

/** Migrates, holding one pass is enough (also after JSON) and history reads the same. */
function migrate(messages: StoreMessage[]): StoreMessage[] {
  const migrated = migrateTurnPresentations(messages).messages;
  const reloaded = restoreSessionMessages(JSON.parse(JSON.stringify(migrated)), "r");
  expect(migrateTurnPresentations(migrated).changed).toBe(false);
  expect(migrateTurnPresentations(reloaded).changed).toBe(false);
  expect(history(migrated)).toEqual(history(messages));
  return migrated;
}

describe("one rail per turn", () => {
  it("keeps the cumulative rail on the last row and takes the earlier ones off", () => {
    const messages = cumulativeTurn();
    const migrated = migrate(messages);
    expect(railRows(migrated).map((message) => message.id)).toEqual([messages.at(-1)!.id]);
    expect(visibleCalls(allSteps(migrated))).toEqual(visibleCalls(allSteps(messages)));
    // The earlier answer's prose stays on the rail, between the calls around it.
    expect(allSteps(migrated).map((step) => step.toolCallId ?? step.messageId)).toEqual([
      "c1",
      messages[3]!.id,
      "c2"
    ]);
  });

  it("folds rails that each list only their own stretch, in turn order", () => {
    const first = [calls("c1"), toolRow("c1")];
    const second = [calls("c2"), toolRow("c2")];
    const messages = [
      user(),
      ...first,
      answer("", stepsOf(first)),
      ...second,
      answer("North is higher.", stepsOf(second))
    ];
    const migrated = migrate(messages);
    expect(railRows(migrated)).toHaveLength(1);
    expect(allSteps(migrated).map((step) => step.toolCallId)).toEqual(["c1", "c2"]);
    expect(migrated.at(-1)!.turnPresentation!.groups?.length).toBeGreaterThan(0);
  });

  it("moves an earlier rail onto the rail rebuilt for a last answer that had none", () => {
    const first = [calls("c1"), toolRow("c1")];
    const messages = [
      user(),
      ...first,
      answer("North so far.", stepsOf(first)),
      calls("c2"),
      toolRow("c2"),
      answer("North is higher.")
    ];
    const migrated = migrate(messages);
    expect(railRows(migrated).map((message) => message.id)).toEqual([messages.at(-1)!.id]);
    expect(allSteps(migrated).flatMap((step) => step.toolCallId ?? [])).toEqual(["c1", "c2"]);
  });

  it("leaves a rail on an earlier row when the last answer added no step", () => {
    const first = [calls("c1"), toolRow("c1")];
    const messages = [user(), ...first, answer("So far.", stepsOf(first)), answer("Done.")];
    const migrated = migrate(messages);
    expect(railRows(migrated).map((message) => message.id)).toEqual([messages[3]!.id]);
  });
});

/** A small deterministic generator (mulberry32). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Rounds of calls with answers in between; each answer's rail is cumulative, partial or absent. */
function inventedChat(seed: number): StoreMessage[] {
  const next = random(seed);
  const messages: StoreMessage[] = [];
  for (let turn = 0; turn < 1 + Math.floor(next() * 3); turn++) {
    messages.push(user());
    const turnRows: StoreMessage[] = [];
    let railedUpTo = 0;
    for (let round = 0; round < 1 + Math.floor(next() * 6); round++) {
      const callId = `s${seed}t${turn}r${round}`;
      const pair = [calls(callId, next() < 0.4 ? `Looking at ${callId}.` : ""), toolRow(callId)];
      messages.push(...pair);
      turnRows.push(...pair);
      if (next() < 0.5) continue;
      const shape = next();
      const listed = shape < 0.5 ? turnRows : turnRows.slice(railedUpTo);
      messages.push(answer(`Answer ${callId}.`, shape < 0.8 ? stepsOf(listed) : undefined));
      if (shape < 0.8) railedUpTo = turnRows.length;
    }
  }
  return messages;
}

describe("one rail per turn, over invented multi-answer chats", () => {
  it("lists every visible tool row's call in exactly one step of its turn", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const messages = inventedChat(seed);
      const migrated = migrate(messages);
      for (const span of listUserTurnSpans(migrated)) {
        const turn = migrated.slice(span.start, span.end);
        const rows = turn.filter((message) => message.role === "tool");
        // A turn without an assistant row has nothing to carry a rail.
        if (!turn.some((message) => message.role === "assistant")) continue;
        expect(railRows(turn).length, `seed ${seed}`).toBeLessThanOrEqual(1);
        const listed = allSteps(turn).flatMap((step) => step.toolCallId ?? []);
        expect(listed.toSorted(), `seed ${seed}`).toEqual(
          rows.map((message) => message.toolCallId!).toSorted()
        );
        const before = visibleCalls(allSteps(messages.slice(span.start, span.end)));
        const after = visibleCalls(allSteps(turn));
        expect(
          [...before].filter((entry) => !after.has(entry)),
          `seed ${seed}`
        ).toEqual([]);
        expect(after, `seed ${seed}`).toEqual(visibleCalls(stepsOf(rows)));
      }
    }
  });
});

describe("paged read of a chat with rails on several rows of one turn", () => {
  const previousHome = process.env.HOME;

  beforeEach(async () => {
    process.env.HOME = await makeTempDir("mokun-rail-owner-");
    await mkdir(getSessionsDir(), { recursive: true });
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  it("returns the rows of a full restore wherever the page boundary cuts the turn", () => {
    // Stored rows are numbered from 1, as a session's own are.
    const messages = [...cumulativeTurn(), user(), answer("Any time.")].map((message, i) => ({
      ...message,
      order: i + 1
    }));
    saveSession("tides", { messages }, defaultSettings, "/work/demo");
    const full = loadRestoredSessionMessages("tides", "full", loadSession)!;
    expect(railRows(full)).toHaveLength(1);
    for (let limit = 1; limit <= 4; limit++) {
      for (let end = 1; end <= full.length; end++) {
        const before = full[end - 1]!.order + 1;
        const page = loadRestoredSessionMessagePage("tides", before, limit, "page")!.messages;
        expect(page.map((message) => message.turnPresentation)).toEqual(
          full.slice(Math.max(0, end - limit), end).map((message) => message.turnPresentation)
        );
      }
    }
  });
});
