import { describe, expect, it } from "vitest";
import { readTurnStep } from "./presentation-step.js";
import { readBrowserPane } from "./browser-pane.js";
import { readIsDevOrigin, readRestartTaskAnswer } from "./browser-dev-task.js";
import { browserShowTab } from "./browser-show.js";

const base = { id: "s1", kind: "tool", phase: "completed", title: "Browser", summary: "" };

describe("browser step decoding", () => {
  it("reads the card of the first step and the fold mark of a later one", () => {
    const carrier = readTurnStep({
      ...base,
      browser: {
        url: "http://localhost:5173/login",
        tabId: "t2",
        card: {
          stepIds: ["s1", "s2"],
          phase: "running",
          count: 2,
          host: "localhost:5173",
          title: "Browser · localhost:5173 · 2 steps",
          steps: [
            { stepId: "s1", label: "Opens /login", phase: "completed" },
            { stepId: "s2", label: "Clicks “Sign in”", phase: "running" },
            { label: "no id" }
          ],
          show: { url: "http://localhost:5173/login", tabId: "t2" },
          image: "artifacts/shot.png"
        }
      }
    });
    expect(carrier?.browser?.card).toMatchObject({
      count: 2,
      phase: "running",
      host: "localhost:5173",
      show: { url: "http://localhost:5173/login", tabId: "t2" },
      image: "artifacts/shot.png"
    });
    expect(carrier?.browser?.card?.steps.map((s) => s.label)).toEqual([
      "Opens /login",
      "Clicks “Sign in”"
    ]);
    const folded = readTurnStep({ ...base, id: "s2", browser: { foldedInto: "s1" } });
    expect(folded?.browser).toEqual({ foldedInto: "s1" });
  });

  it("drops a card without steps and leaves other steps without a browser object", () => {
    expect(readTurnStep({ ...base, browser: { card: { title: "x", steps: [] } } })?.browser).toBe(
      undefined
    );
    expect(readTurnStep(base)?.browser).toBeUndefined();
  });
});

describe("show target", () => {
  const tabs = [
    { id: "a", title: "", url: "http://localhost:5173/login?x=1", active: true, crashed: false },
    { id: "b", title: "", url: "http://localhost:3000/", active: false, crashed: false }
  ];
  it("prefers the named tab, then the tab on the same origin and path, else nothing", () => {
    expect(browserShowTab(tabs, { url: "http://localhost:3000/", tabId: "a" })).toBe("a");
    expect(browserShowTab(tabs, { url: "http://localhost:3000", tabId: "gone" })).toBe("b");
    expect(browserShowTab(tabs, { url: "http://localhost:5173/login#top" })).toBe("a");
    expect(browserShowTab(tabs, { url: "http://localhost:5173/other" })).toBeNull();
    expect(browserShowTab(tabs, { url: "" })).toBeNull();
  });
});

describe("dev task", () => {
  it("decodes the task of a load error", () => {
    const pane = readBrowserPane({
      url: "http://localhost:5173/",
      loadError: {
        url: "http://localhost:5173/",
        message: "refused",
        code: "ERR_CONNECTION_REFUSED",
        task: {
          taskId: "t9",
          command: "npm run dev",
          status: "exited",
          exitCode: 1,
          log: ["boom", 3, "stack"]
        }
      }
    });
    expect(pane?.loadError?.task).toEqual({
      taskId: "t9",
      command: "npm run dev",
      status: "exited",
      exitCode: 1,
      log: ["boom", "stack"]
    });
    expect(
      readBrowserPane({ url: "u", loadError: { message: "m", task: {} } })?.loadError?.task
    ).toBe(undefined);
  });

  it("reads the restart and dev-origin answers", () => {
    expect(readRestartTaskAnswer({ success: true }, "f")).toEqual({ ok: true });
    expect(readRestartTaskAnswer({ success: false, error: "no" }, "f")).toEqual({
      ok: false,
      reason: "no"
    });
    expect(readRestartTaskAnswer(null, "f")).toEqual({ ok: false, reason: "f" });
    expect(readIsDevOrigin({ success: true, isDevOrigin: true })).toBe(true);
    expect(readIsDevOrigin({ success: true, origins: [] })).toBe(false);
  });
});
