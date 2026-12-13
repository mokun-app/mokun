import { describe, expect, it } from "vitest";
import { recordingClock } from "../test/recording-moment-clock.js";
import {
  NOTHING_WRITTEN,
  beginSavePaint,
  pageControlsOf,
  pendingChanges,
  targetAfterWrites,
  tokensAfterWrite,
  writeBaseline,
  writtenAfter,
  writtenTweaks,
  writeDraftChanges,
  type DesignEditRequest
} from "./design-edit-requests.js";

const heading = {
  anchor: {
    selector: "h1",
    label: "Heading",
    rect: { x: 0, y: 0, width: 10, height: 10 },
    viewport: { width: 100, height: 100 }
  },
  text: "Hello",
  style: { "font-size": "32px" }
};

describe("pendingChanges", () => {
  const drafts = {
    editing: null,
    style: {},
    text: "",
    runs: null,
    tokens: { "--accent": "#000000" },
    tweaks: [{ id: "hero", value: "centered" }],
    written: NOTHING_WRITTEN
  };

  it("writes the raw tokens first, then each changed tweak, and only while tweaking", () => {
    expect(pendingChanges({ ...drafts, tweaking: true })).toEqual([
      { kind: "tokens", vars: { "--accent": "#000000" } },
      { kind: "tweak", id: "hero", value: "centered" }
    ]);
    expect(pendingChanges({ ...drafts, tweaking: false })).toEqual([]);
    expect(pendingChanges({ ...drafts, tweaking: true, tokens: {} })).toEqual([
      { kind: "tweak", id: "hero", value: "centered" }
    ]);
  });

  it("writes an element's style, then its text, then the tokens it changed", () => {
    expect(
      pendingChanges({
        ...drafts,
        editing: heading,
        tweaking: false,
        style: { "font-weight": "700" },
        text: "Hi"
      })
    ).toEqual([
      { kind: "style", selector: "h1", props: { "font-weight": "700" } },
      { kind: "text", from: "Hello", to: "Hi", selector: "h1" },
      { kind: "tokens", vars: { "--accent": "#000000" } }
    ]);
  });

  it("leaves out what an earlier flush already wrote, and takes the written text as the next 'from'", () => {
    const written = writtenAfter(NOTHING_WRITTEN, [
      { kind: "style", selector: "h1", props: { "font-weight": "700" } },
      { kind: "text", from: "Hello", to: "Hi", selector: "h1" }
    ]);
    expect(
      pendingChanges({
        ...drafts,
        editing: heading,
        tweaking: false,
        tokens: {},
        style: { "font-weight": "700", "font-size": "24px" },
        text: "Hi there",
        written
      })
    ).toEqual([
      { kind: "style", selector: "h1", props: { "font-size": "24px" } },
      { kind: "text", from: "Hi", to: "Hi there", selector: "h1" }
    ]);
  });

  it("writes the runs of an element with inline children, paired with their old text", () => {
    const runs = { anchor: heading.anchor, style: heading.style, runs: ["Ship ", "fast"] };
    expect(
      pendingChanges({
        ...drafts,
        editing: runs,
        tweaking: false,
        tokens: {},
        runs: ["Ship ", "faster"]
      })
    ).toEqual([
      {
        kind: "text",
        selector: "h1",
        runs: [
          { from: "Ship ", to: "Ship " },
          { from: "fast", to: "faster" }
        ]
      }
    ]);
    expect(
      pendingChanges({
        ...drafts,
        editing: runs,
        tweaking: false,
        tokens: {},
        runs: ["Ship ", "fast"]
      })
    ).toEqual([]);
  });
});

describe("pageControlsOf", () => {
  it("lists the declared tweaks and leaves out the tokens they drive", () => {
    const controls = pageControlsOf({
      tokens: [
        { name: "--density", value: "1", kind: "number" },
        { name: "--radius", value: "8px", kind: "length" }
      ],
      tweaks: [
        {
          id: "density",
          label: "Dichte",
          kind: "range",
          var: "--density",
          min: 0,
          max: 2,
          value: 1
        }
      ]
    });
    expect(controls.tweaks.map((tweak) => tweak.id)).toEqual(["density"]);
    expect(controls.tokens.map((token) => token.name)).toEqual(["--radius"]);
    expect(pageControlsOf({ success: true })).toEqual({ tweaks: [], tokens: [] });
  });
});

describe("writeDraftChanges", () => {
  const changes: DesignEditRequest[] = [
    { kind: "tweak", id: "a", value: 1 },
    { kind: "tweak", id: "b", value: 2 },
    { kind: "tweak", id: "c", value: 3 }
  ];

  it("writes in order and reports all of them", async () => {
    const seen: string[] = [];
    const result = await writeDraftChanges(
      async (change) => {
        seen.push(change.kind === "tweak" ? change.id : "?");
        return { css: null };
      },
      changes,
      () => true
    );
    expect(seen).toEqual(["a", "b", "c"]);
    expect(result).toEqual({ written: changes, error: null });
  });

  it("stops at the first refusal and says what already landed", async () => {
    const result = await writeDraftChanges(
      async (change) =>
        change.kind === "tweak" && change.id === "b" ? { error: "No" } : { css: null },
      changes,
      () => true
    );
    expect(result).toEqual({ written: [changes[0]], error: "No" });
  });

  it("applies nothing once the editor was closed or the page left", async () => {
    let current = true;
    const result = await writeDraftChanges(
      async () => {
        current = false;
        return { css: null };
      },
      changes,
      () => current
    );
    expect(result).toBeNull();
  });
});

describe("what a flush leaves behind", () => {
  it("remembers written values and shows them in the element and the token list", () => {
    const written = writtenAfter(NOTHING_WRITTEN, [
      { kind: "tweak", id: "hero", value: "centered" },
      { kind: "tokens", vars: { "--accent": "#000000" } },
      { kind: "style", selector: "h1", props: { color: "red" } },
      { kind: "text", selector: "h1", runs: [{ from: "a", to: "b" }] }
    ]);
    expect(writtenTweaks(written)).toEqual([{ id: "hero", value: "centered" }]);
    expect(targetAfterWrites(heading, written)).toMatchObject({
      style: { "font-size": "32px", color: "red" },
      runs: ["b"]
    });
    expect(
      tokensAfterWrite(
        [
          { name: "--accent", value: "#d9480f", kind: "color" },
          { name: "--radius", value: "8px", kind: "length" }
        ],
        written.tokens
      ).map((token) => token.value)
    ).toEqual(["#000000", "8px"]);
  });
});

describe("writeBaseline", () => {
  it("keeps an editing session to the state it started with", () => {
    expect(writeBaseline(true, 100, 900)).toBe(100);
    expect(writeBaseline(true, undefined, 900)).toBeUndefined();
  });

  it("names the newest state it knows without a session", () => {
    expect(writeBaseline(false, 110, 100)).toBe(110);
    expect(writeBaseline(false, 110, 200)).toBe(200);
    expect(writeBaseline(false, undefined, 100)).toBe(100);
    expect(writeBaseline(false, undefined, undefined)).toBeUndefined();
  });
});

describe("save timing", () => {
  const page = { sessionId: "s1", ref: "a.html" };
  const mixed: DesignEditRequest[] = [
    { kind: "style", selector: "h1", props: { color: "red" } },
    { kind: "text", from: "a", to: "b" },
    { kind: "style", selector: "h2", props: { color: "blue" } }
  ];

  it("names the moment of a save by the distinct kinds it writes", () => {
    const { clock, sent, paint } = recordingClock();
    expect(beginSavePaint(clock, page, [])).toBeUndefined();
    expect(beginSavePaint(clock, null, mixed)).toBeUndefined();
    expect(beginSavePaint(undefined, page, mixed)).toBeUndefined();
    expect(beginSavePaint(clock, page, mixed)).toBeDefined();
    paint("s1/a.html");
    expect(sent.map((entry) => entry.report)).toMatchObject([
      { moment: "edit_painted", variant: "style_text", outcome: "ok" }
    ]);
  });

  it("ends the timing as failed on a refusal and drops it when nothing applies", async () => {
    const refused = recordingClock();
    await writeDraftChanges(
      async () => ({ error: "No" }),
      mixed,
      () => true,
      beginSavePaint(refused.clock, page, mixed)
    );
    expect(refused.sent.map((entry) => entry.report.outcome)).toEqual(["failed"]);

    const left = recordingClock();
    await writeDraftChanges(
      async () => ({ css: null }),
      mixed,
      () => false,
      beginSavePaint(left.clock, page, mixed)
    );
    left.paint("s1/a.html");
    expect(left.sent).toEqual([]);
  });
});
