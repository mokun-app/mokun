import { describe, expect, it } from "vitest";

import { browserStepFacts, foldBrowserSteps } from "./browser-step-card.js";
import { finalizeTurnPresentation } from "./build-turn-collapse-summary.js";
import { LiveTurnTracker } from "./live-turn-tracker.js";
import { localizeLiveTurn } from "./localize-wire.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";

function result(url: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ success: true, action: "x", url, title: "T", ...extra });
}

/** One finished browser call on a tracker, with the facts the bridge stamps at settle. */
function browserCall(
  tracker: LiveTurnTracker,
  id: string,
  args: Record<string, unknown>,
  output: string,
  images?: string[]
): void {
  tracker.upsertTool({ toolCallId: id, toolName: "browser", args });
  tracker.completeTool(id);
  const browser = browserStepFacts({ args, output, ...(images ? { images } : {}) });
  if (browser) tracker.setStepFields(id, { browser });
}

function loginFlow(): LiveTurnTracker {
  const tracker = new LiveTurnTracker();
  browserCall(
    tracker,
    "c1",
    { action: "navigate", url: "http://localhost:5173/login" },
    result("http://localhost:5173/login", { tabChange: { count: 1, activeTab: "t1", url: "u" } })
  );
  browserCall(
    tracker,
    "c2",
    { action: "type", target: { name: "E-Mail" }, text: "a@example.com" },
    result("http://localhost:5173/login")
  );
  browserCall(
    tracker,
    "c3",
    { action: "click", target: { name: "Sign in" } },
    result("http://localhost:5173/home?token=abc123"),
    ["shots/home.png"]
  );
  return tracker;
}

describe("browser step card", () => {
  it("folds consecutive browser calls into one card on the first step", () => {
    const steps = loginFlow().getPresentation()!.steps;
    expect(steps).toHaveLength(3);
    const card = steps[0]!.browser!.card!;
    expect(card).toMatchObject({
      stepIds: steps.map((step) => step.id),
      phase: "completed",
      count: 3,
      host: "localhost:5173",
      title: "Browser · localhost:5173 · 3 steps",
      image: "shots/home.png",
      show: { tabId: "t1" }
    });
    expect(card.show?.url).toContain("http://localhost:5173/home");
    expect(card.show?.url).not.toContain("abc123");
    expect(card.steps.map((step) => step.label)).toEqual([
      "opening localhost:5173/login",
      "typing into “E-Mail”",
      "clicking “Sign in”"
    ]);
    expect(steps[1]!.browser!.foldedInto).toBe(steps[0]!.id);
    expect(steps[2]!.browser!.foldedInto).toBe(steps[0]!.id);
    expect(steps[1]!.browser!.card).toBeUndefined();
  });

  it("does not let thinking end a stretch, but any other step does", () => {
    const tracker = loginFlow();
    tracker.upsertThinking("hm");
    tracker.completeThinking("hm");
    browserCall(tracker, "c4", { action: "snapshot" }, result("http://localhost:5173/home"));
    tracker.upsertTool({ toolCallId: "r1", toolName: "workspace_read", args: { path: "a.ts" } });
    tracker.completeTool("r1");
    browserCall(tracker, "c5", { action: "reload" }, result("http://localhost:5173/home"));
    const cards = tracker
      .getPresentation()!
      .steps.flatMap((step) => (step.browser?.card ? [step.browser.card] : []));
    expect(cards.map((card) => card.count)).toEqual([4, 1]);
  });

  it("is running while a step runs and ends on the last step's phase", () => {
    const tracker = loginFlow();
    tracker.upsertTool({ toolCallId: "c9", toolName: "browser", args: { action: "click" } });
    expect(tracker.getPresentation()!.steps[0]!.browser!.card!.phase).toBe("running");
    tracker.completeTool("c9", "failed");
    const card = tracker.getPresentation()!.steps[0]!.browser!.card!;
    expect(card.phase).toBe("failed");
    expect(card.steps.at(-1)!.phase).toBe("failed");
  });

  it("keeps unchanged steps the same object across reads and refolds a persisted rail", () => {
    const tracker = loginFlow();
    const first = tracker.getPresentation()!.steps;
    const second = tracker.getPresentation()!.steps;
    expect(second[0]).toBe(first[0]);
    expect(second[2]).toBe(first[2]);
    const finished = finalizeTurnPresentation(tracker.getPresentation()!);
    expect(finished.steps[0]!.browser!.card!.count).toBe(3);
    expect(foldBrowserSteps(finished.steps)[0]!.browser!.card).toEqual(
      finished.steps[0]!.browser!.card
    );
  });

  it("keeps a step without facts in the stretch under its rail title", () => {
    const steps: TurnStepSnapshot[] = [
      {
        id: "a",
        kind: "tool",
        phase: "completed",
        title: "Opened a page",
        summary: "",
        icon: "browser",
        toolName: "browser"
      }
    ];
    const card = foldBrowserSteps(steps)[0]!.browser!.card!;
    expect(card).toMatchObject({ count: 1, title: "Browser · 1 step" });
    expect(card.steps[0]!.label).toBe("Opened a page");
    expect(card.show).toBeUndefined();
  });

  it("answers no facts without the call's arguments and reads only the head line of the result", () => {
    expect(browserStepFacts({ args: undefined, output: result("http://a.test/") })).toBeUndefined();
    const facts = browserStepFacts({
      args: { action: "screenshot" },
      output: `${result("http://a.test/")}\n[Browser screenshot attached]`
    });
    expect(facts).toMatchObject({ url: "http://a.test/" });
  });

  describe("steps in the user's own browser", () => {
    const EDGE = { connection: { state: "connected", browser: "Microsoft Edge" } };
    const own = (
      tracker: LiveTurnTracker,
      id: string,
      action: string,
      extra = {},
      shots?: string[]
    ) =>
      browserCall(
        tracker,
        id,
        { action, engine: "chrome" },
        result("https://garden.example/beds", { tabChange: { activeTab: "t9" }, ...extra }),
        shots
      );
    const cardsOf = (tracker: LiveTurnTracker) =>
      tracker
        .getPresentation()!
        .steps.flatMap((step) => (step.browser?.card ? [step.browser.card] : []));

    it("are a card that names the browser once and offers nothing in the pane", () => {
      const tracker = new LiveTurnTracker();
      own(tracker, "o1", "tabs", EDGE);
      own(tracker, "o2", "snapshot");
      const [card] = cardsOf(tracker);
      expect(card).toMatchObject({
        count: 2,
        ownBrowser: "Microsoft Edge",
        host: "garden.example",
        title: "Microsoft Edge · garden.example · 2 steps"
      });
      expect(card!.show).toBeUndefined();
      expect(card!.steps.map((step) => step.label)).toEqual([
        "looking at open tabs",
        "reading the page"
      ]);
    });

    it("make a card apart from the pane's steps", () => {
      const tracker = loginFlow();
      own(tracker, "o1", "tabs", EDGE);
      own(tracker, "o2", "screenshot", {}, ["shots/beds.png"]);
      const [pane, mine] = cardsOf(tracker);
      expect(pane).toMatchObject({ count: 3, show: { tabId: "t1" } });
      expect(pane!.ownBrowser).toBeUndefined();
      expect(mine).toMatchObject({ count: 2, image: "shots/beds.png" });
    });

    it("stay one card while a step runs, under a worded name until an answer gives the browser's", () => {
      const tracker = new LiveTurnTracker();
      own(tracker, "o1", "snapshot");
      tracker.upsertTool({
        toolCallId: "o2",
        toolName: "browser",
        args: { action: "click", engine: "chrome", target: { name: "Beds" } }
      });
      const [card, ...others] = cardsOf(tracker);
      expect(others).toEqual([]);
      expect(card).toMatchObject({ phase: "running", count: 2, ownBrowser: "Your browser" });
      const steps = tracker.getPresentation()!.steps;
      const german = localizeLiveTurn({ turnId: "t", steps }, "de") as {
        steps: Array<{ browser?: { card?: { ownBrowser?: string; title: string } } }>;
      };
      expect(german.steps[0]!.browser!.card).toMatchObject({
        ownBrowser: "Dein Browser",
        title: "Dein Browser · garden.example · 2 Schritte"
      });
    });
  });

  it("words the card in the client's language and keeps data as is", () => {
    const steps = loginFlow().getPresentation()!.steps;
    const live = localizeLiveTurn({ turnId: "t", steps }, "de") as {
      steps: Array<{ browser?: { card?: { title: string; steps: Array<{ label: string }> } } }>;
    };
    const card = live.steps[0]!.browser!.card!;
    expect(card.title).toBe("Browser · localhost:5173 · 3 Schritte");
    expect(card.steps[2]!.label).toBe("klicke auf „Sign in“");
    expect(card.steps[0]!.label).toContain("localhost:5173/login");
  });
});
