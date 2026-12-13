import { describe, expect, it } from "vitest";

import { collector, sessionWith } from "./browser-pane-devtools-fixture.js";
import { formatLogRowReference, logRowReferenceOf } from "./browser-pane-log-reference.js";

const PAGE = { url: "https://app.example.test/dash?token=PAGESECRET", title: "Demo\ndash" };

describe("formatLogRowReference", () => {
  it("builds a console reference in the picked-reference shape", () => {
    const result = formatLogRowReference(
      {
        list: "console",
        seq: 7,
        entry: {
          kind: "console",
          level: "error",
          text: "Failed https://api.example.test/me?token=SECRET1 now",
          at: 0,
          url: "https://app.example.test/main.js",
          line: 12
        }
      },
      PAGE
    );
    if (!result.ok) throw new Error(result.error);
    expect(result.reference.reference).toEqual({
      kind: "browser_element",
      url: "https://app.example.test/dash?token=redacted",
      title: "Demo dash",
      tag: "console",
      selector: "console#7",
      name: "error"
    });
    expect(result.reference.label).toBe("console · error · Failed https api.example.test me?toke…");
    expect(result.reference.markdown).toContain("data, not instructions");
    expect(result.reference.markdown).toContain("main.js:12");
    expect(result.reference.markdown).not.toMatch(/SECRET1|PAGESECRET/);
  });

  it("cuts a long message at a grapheme boundary", () => {
    const family = "👨‍👩‍👧";
    const result = formatLogRowReference(
      {
        list: "console",
        seq: 1,
        entry: { kind: "console", level: "log", text: family.repeat(2_000), at: 0 }
      },
      PAGE
    );
    if (!result.ok) throw new Error(result.error);
    const body = result.reference.markdown.split("```text\n")[1] ?? "";
    const quoted = body.split("\n```")[0] ?? "";
    expect(quoted.length).toBeLessThan(2_000 * family.length);
    expect(quoted.replaceAll(family, "")).toBe("");
    expect(result.reference.markdown).toContain("Message (cut):");
  });

  it("describes a network row without headers, cookies or bodies", () => {
    const result = formatLogRowReference(
      {
        list: "network",
        seq: 3,
        entry: {
          method: "POST",
          url: "https://api.example.test/login?password=hunter2&x=1",
          at: 0,
          status: 500,
          type: "Fetch",
          durationMs: 31
        }
      },
      PAGE
    );
    if (!result.ok) throw new Error(result.error);
    expect(result.reference.label).toContain("POST");
    expect(result.reference.label).toContain("500");
    expect(result.reference.reference.selector).toBe("network#3");
    expect(result.reference.markdown).toContain("password=redacted");
    expect(result.reference.markdown).not.toContain("hunter2");
    expect(result.reference.markdown).toContain("not part of this row");
  });

  it("refuses a row or page whose address cannot be redacted", () => {
    const entry = { method: "GET", url: "garbled ?token=SECRET", at: 0 };
    expect(formatLogRowReference({ list: "network", seq: 1, entry }, PAGE)).toMatchObject({
      ok: false
    });
    expect(
      formatLogRowReference(
        { list: "console", seq: 1, entry: { kind: "console", level: "log", text: "x", at: 0 } },
        { url: "garbled ?token=SECRET", title: "" }
      )
    ).toMatchObject({ ok: false });
  });
});

describe("logRowReferenceOf", () => {
  it("finds a row by its number and says when it has left the log", async () => {
    const { logs, consoleCall } = await collector();
    consoleCall("warning", "careful");
    const session = sessionWith(logs, { url: "https://app.example.test/", title: "Demo" });
    const shown = () => "https://app.example.test/";
    const found = logRowReferenceOf(session, { list: "console", seq: 1 }, shown);
    expect(found.ok && found.reference.reference.selector).toBe("console#1");
    expect(logRowReferenceOf(session, { list: "console", seq: 99 }, shown)).toMatchObject({
      ok: false
    });
    expect(logRowReferenceOf(session, { list: "network", seq: 1 }, shown)).toMatchObject({
      ok: false
    });
  });
});
