import { describe, expect, it } from "vitest";

import { createHerdr } from "./herdr.js";
import { testHost } from "./test-support/host.js";

const INSIDE = { HERDR_ENV: "1", HERDR_BIN_PATH: "/opt/herdr", HERDR_PANE_ID: "w1:p2" };
const CHAT = "chat-1";

function setUp(view: Record<string, unknown> = {}, cwd?: string) {
  const { app } = testHost({}, { focusedSessionId: CHAT, ...view });
  const sent: string[][] = [];
  const answers: Array<() => void> = [];
  const herdr = createHerdr(app, cwd ?? app.folder, INSIDE, () => ({
    report: (args, done) => {
      sent.push(args);
      answers.push(done);
    },
    release: (args) => sent.push(args)
  }))!;
  const change = (next: Record<string, unknown>) => {
    Object.assign(app.store.getSnapshot(), next);
    herdr.sync();
  };
  const stream = (part: Record<string, unknown>) => ({
    stream: { ...app.store.getSnapshot().stream, ...part }
  });
  return { app, herdr, sent, answers, change, stream };
}

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];
const states = (sent: string[][]) => sent.map((args) => after(args, "--state"));

describe("herdr", () => {
  it("is absent outside a herdr pane", () => {
    const { app } = testHost({}, {});
    expect(createHerdr(app, app.folder, {})).toBeNull();
    expect(createHerdr(app, app.folder, { ...INSIDE, HERDR_PANE_ID: "" })).toBeNull();
  });

  it("reports a change once, with a rising number", () => {
    const { herdr, sent, answers, change, stream } = setUp();
    herdr.sync();
    answers.shift()!();
    herdr.sync();
    change(stream({ scalars: { generating: true } }));
    expect(states(sent)).toEqual(["idle", "working"]);
    const [first, second] = sent.map((args) => Number(after(args, "--seq")));
    expect(second).toBeGreaterThan(first!);
  });

  it("drops what changed in between while a report is on its way", () => {
    const { herdr, sent, answers, change, stream } = setUp();
    herdr.sync();
    change(stream({ scalars: { generating: true } }));
    change({ pendingUserInput: { id: "q", question: "Which\nharbour?" } });
    expect(sent).toHaveLength(1);
    answers.shift()!();
    expect(states(sent)).toEqual(["idle", "blocked"]);
    expect(after(sent[1]!, "--message")).toBe("Which harbour?");
  });

  it("names the command back to the chat, but none that herdr refuses", () => {
    const messages = [{ role: "user", text: "Hello" }];
    const here = setUp();
    here.change(here.stream({ messages }));
    expect(here.sent[0]!.slice(-4)).toEqual(["--", "mokun", "-r", CHAT]);
    const elsewhere = setUp({}, "/somewhere/else");
    Object.assign(elsewhere.app, { folder: "/work/pilot's log" });
    elsewhere.change(elsewhere.stream({ messages }));
    expect(elsewhere.sent[0]).not.toContain("--");
    expect(states(elsewhere.sent)).toEqual(["idle"]);
  });

  it("gives the pane back once and stays quiet afterwards", () => {
    const { herdr, sent, change, stream } = setUp();
    herdr.release();
    herdr.release();
    change(stream({ scalars: { generating: true } }));
    expect(sent.map((args) => args.slice(0, 3))).toEqual([["pane", "release-agent", "w1:p2"]]);
  });
});
