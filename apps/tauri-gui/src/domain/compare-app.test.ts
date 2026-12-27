import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  COMPARE_PROPERTIES,
  COMPARE_SUBJECTS,
  MAX_REMEMBERED_ADDRESSES,
  differenceLine,
  readCompareBeforeOutcome,
  readCompareOutcome,
  rememberAddress
} from "./compare-app.js";

const compared = {
  success: true,
  identical: false,
  differences: [
    {
      kind: "color",
      subject: "button",
      property: "backgroundColor",
      mockup: "#0e7490",
      app: "#7c3aed"
    }
  ],
  omitted: 2,
  appUrl: "http://localhost:5173/pricing",
  mockupPngBase64: "AAAA",
  appPngBase64: "BBBB"
};

describe("readCompareOutcome", () => {
  it("reads a comparison with both pictures and the differences", () => {
    expect(readCompareOutcome({ kind: "ok", result: compared })).toEqual({
      kind: "compared",
      appUrl: "http://localhost:5173/pricing",
      mockupPng: "AAAA",
      appPng: "BBBB",
      differences: [
        {
          subject: "button",
          property: "backgroundColor",
          mockup: "#0e7490",
          app: "#7c3aed"
        }
      ],
      omitted: 2
    });
  });

  it("asks to confirm a host the runtime does not open unasked", () => {
    expect(
      readCompareOutcome({
        kind: "ok",
        result: {
          success: false,
          code: "compare_host_unconfirmed",
          host: "staging.example.com",
          error: "Confirm that Mokun may open staging.example.com."
        }
      })
    ).toEqual({ kind: "needsConfirmation", host: "staging.example.com" });
  });

  it("carries the runtime's own words for a failure", () => {
    expect(
      readCompareOutcome({
        kind: "ok",
        result: { success: false, code: "url_invalid", error: "Use the web address of a site." }
      })
    ).toEqual({ kind: "failed", message: "Use the web address of a site." });
    expect(readCompareOutcome({ kind: "transportError", message: "offline" })).toEqual({
      kind: "failed",
      message: "offline"
    });
  });

  it("drops an entry without both values and counts only what the runtime left out", () => {
    const outcome = readCompareOutcome({
      kind: "ok",
      result: { ...compared, differences: [{ subject: "button" }], omitted: 1 }
    });
    expect(outcome).toMatchObject({ kind: "compared", differences: [], omitted: 1 });
  });

  it("fails on an answer that lacks a picture or lists no differences", () => {
    for (const result of [
      { ...compared, appPngBase64: undefined },
      { ...compared, differences: "none" },
      null,
      "ok"
    ]) {
      expect(readCompareOutcome({ kind: "ok", result })).toMatchObject({ kind: "failed" });
    }
  });
});

describe("differenceLine", () => {
  it("words a difference with the element and the property in plain terms", () => {
    expect(
      differenceLine({
        subject: "button",
        property: "backgroundColor",
        mockup: "#0e7490",
        app: "#7c3aed"
      })
    ).toBe("Button: background color differs (mockup #0e7490 · app #7c3aed)");
    expect(
      differenceLine({ subject: "page", property: "cornerRadius", mockup: "4px", app: "12px" })
    ).toBe("Page: corner radius differs (mockup 4px · app 12px)");
  });
});

describe("rememberAddress", () => {
  it("puts the newest first, drops an earlier copy and stays within the cap", () => {
    expect(rememberAddress(["http://a/", "http://b/"], "http://b/")).toEqual([
      "http://b/",
      "http://a/"
    ]);
    const many = Array.from({ length: MAX_REMEMBERED_ADDRESSES }, (_, i) => `http://host${i}/`);
    const next = rememberAddress(many, "http://new/");
    expect(next).toHaveLength(MAX_REMEMBERED_ADDRESSES);
    expect(next[0]).toBe("http://new/");
  });

  it("does not remember a blank address", () => {
    expect(rememberAddress(["http://a/"], "   ")).toEqual(["http://a/"]);
  });
});

describe("readCompareBeforeOutcome", () => {
  it("words the runtime's failure codes itself", () => {
    const code = (value: string) =>
      readCompareBeforeOutcome({ kind: "ok", result: { success: false, code: value, error: "x" } });
    expect(code("no_baseline")).toEqual({
      kind: "failed",
      message: "There is no earlier picture of this page yet."
    });
    expect(code("no_page")).toMatchObject({ kind: "failed" });
    expect(code("local_only")).toMatchObject({ kind: "failed" });
    expect(code("compare_failed")).toEqual({ kind: "failed", message: "x" });
  });

  it("reads a success like the Canvas compare and words the sides before / now", () => {
    const outcome = readCompareBeforeOutcome({
      kind: "ok",
      result: {
        success: true,
        appUrl: "http://localhost:5173/",
        mockupPngBase64: "AA",
        appPngBase64: "BB",
        differences: [
          { subject: "button", property: "backgroundColor", mockup: "red", app: "blue" }
        ],
        omitted: 0,
        beforeAt: 5,
        device: "desktop"
      }
    });
    expect(outcome).toMatchObject({ kind: "compared", mockupPng: "AA", appPng: "BB" });
    if (outcome.kind === "compared") {
      expect(differenceLine(outcome.differences[0]!, "before")).toBe(
        "Button: background color changed (before red · now blue)"
      );
    }
  });
});

const vocabulary = JSON.parse(
  readFileSync(
    new URL("../../../../contracts/design-compare-vocabulary.json", import.meta.url),
    "utf8"
  )
) as { subjects: string[]; properties: string[] };

describe("contracts/design-compare-vocabulary.json", () => {
  it("is the vocabulary this client reads and words", () => {
    expect(COMPARE_SUBJECTS).toEqual(vocabulary.subjects);
    expect(COMPARE_PROPERTIES).toEqual(vocabulary.properties);
    for (const subject of COMPARE_SUBJECTS) {
      for (const property of COMPARE_PROPERTIES) {
        const line = differenceLine({ subject, property, mockup: "a", app: "b" });
        expect(line).not.toContain("canvasCompare.");
      }
    }
  });
});

describe("a difference in words this client does not know", () => {
  const outcome = readCompareOutcome({
    kind: "ok",
    result: {
      success: true,
      appUrl: "http://localhost:5173/",
      mockupPngBase64: "AA",
      appPngBase64: "BB",
      differences: [
        { subject: "sidebar", property: "textColor", mockup: "red", app: "blue" },
        { subject: "button", property: "opacity", mockup: "1", app: "0.5" }
      ],
      omitted: 1
    }
  });

  it("is listed as another difference with both values", () => {
    expect(outcome).toMatchObject({ kind: "compared", omitted: 1 });
    if (outcome.kind !== "compared") return;
    expect(outcome.differences.map((difference) => differenceLine(difference))).toEqual([
      "Other difference (mockup red · app blue)",
      "Other difference (mockup 1 · app 0.5)"
    ]);
    expect(differenceLine(outcome.differences[0]!, "before")).toBe(
      "Other difference (before red · now blue)"
    );
  });
});
