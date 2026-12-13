import { describe, expect, it, vi } from "vitest";

import { collector, sessionWith } from "./browser-pane-devtools-fixture.js";
import {
  devtoolsAnswer,
  devtoolsLevel,
  redactUrlsInText,
  redactedAddress,
  shapeNetworkRow
} from "./browser-pane-devtools.js";
import { BROWSER_PANE_CONSOLE_CAP } from "./browser-pane-diagnostics.js";

const PAGE = { url: "https://app.example.test/", title: "Demo" };

describe("devtoolsAnswer", () => {
  it("lists rows oldest first with counts of the whole ring and the omitted number", async () => {
    const { logs, consoleCall, request } = await collector();
    consoleCall("error", "boom");
    consoleCall("warning", "careful");
    consoleCall("log", "hi");
    consoleCall("debug", "dbg");
    request("a", "https://api.example.test/ok", 200);
    request("b", "https://api.example.test/missing", 404);
    request("c", "https://api.example.test/slow");

    const answer = devtoolsAnswer(sessionWith(logs, PAGE), { limit: 2 });
    expect(answer.ok && !answer.unchanged && answer).toMatchObject({
      tabId: "tab-1",
      console: {
        counts: { error: 1, warning: 1, info: 1, debug: 1, total: 4 },
        omitted: 2,
        rows: [
          { level: "info", text: "hi" },
          { level: "debug", text: "dbg" }
        ]
      },
      network: { counts: { total: 3, failed: 1, pending: 1 }, omitted: 1 }
    });
  });

  it("answers unchanged for the cursor it gave and a fresh read once the log moves", async () => {
    const { logs, consoleCall, request } = await collector();
    consoleCall("log", "first");
    request("a", "https://api.example.test/x");
    const session = sessionWith(logs, PAGE);
    const first = devtoolsAnswer(session, {});
    if (!first.ok) throw new Error(first.error);
    expect(devtoolsAnswer(session, { cursor: first.cursor })).toEqual({
      ok: true,
      unchanged: true,
      tabId: "tab-1",
      cursor: first.cursor
    });
    request("a", "https://api.example.test/x", 201);
    const second = devtoolsAnswer(session, { cursor: first.cursor });
    expect(second.ok && !second.unchanged && second.network.rows[0]).toMatchObject({ status: 201 });
  });

  it("keeps a row's number while the ring slides past older rows", async () => {
    const { logs, consoleCall } = await collector();
    for (let index = 0; index < BROWSER_PANE_CONSOLE_CAP + 5; index += 1) {
      consoleCall("log", `line ${index}`);
    }
    const answer = devtoolsAnswer(sessionWith(logs, PAGE), { limit: 1 });
    expect(answer.ok && !answer.unchanged && answer.console.rows[0]).toMatchObject({
      seq: BROWSER_PANE_CONSOLE_CAP + 5,
      text: `line ${BROWSER_PANE_CONSOLE_CAP + 4}`
    });
  });

  it("redacts addresses in rows and inside page text, and names the missing tab", async () => {
    const { logs, consoleCall, request } = await collector();
    consoleCall(
      "error",
      "GET https://api.example.test/me?token=SECRET123&a=1 failed (see https://x.test/#access_token=SECRET456)."
    );
    request("a", "https://api.example.test/cb?code=SECRET789&q=1", 200);
    const answer = devtoolsAnswer(sessionWith(logs, PAGE), {});
    const text = JSON.stringify(answer);
    expect(text).not.toMatch(/SECRET\d+/);
    expect(text).toContain("token=redacted&a=1");
    expect(devtoolsAnswer(sessionWith(logs, PAGE), { tabId: "tab-9" })).toEqual({
      ok: false,
      error: "No open tab has this id."
    });
  });

  it("raises the revision callback on every change", async () => {
    const onChange = vi.fn();
    const { consoleCall, request } = await collector(onChange);
    onChange.mockClear();
    consoleCall("log", "x");
    request("a", "https://a.test/");
    request("a", "https://a.test/", 200);
    expect(onChange).toHaveBeenCalledTimes(4);
  });
});

describe("shaping", () => {
  it("withholds a request whose address cannot be checked", () => {
    expect(
      shapeNetworkRow(1, { method: "GET", url: "data-ish ?token=SECRET", at: 1 })
    ).toBeUndefined();
    expect(redactedAddress("not a url ?token=SECRET")).toBeUndefined();
  });

  it("reads console types as language-free levels", () => {
    const level = (type: string) =>
      devtoolsLevel({ kind: "console", level: type, text: "", at: 0 });
    expect([level("assert"), level("warn"), level("trace"), level("table")]).toEqual([
      "error",
      "warning",
      "debug",
      "info"
    ]);
    expect(devtoolsLevel({ kind: "exception", level: "log", text: "", at: 0 })).toBe("error");
  });

  it("keeps trailing punctuation outside a redacted address", () => {
    expect(redactUrlsInText("see (https://a.test/?key=K1).")).toBe(
      "see (https://a.test/?key=redacted)."
    );
  });
});
