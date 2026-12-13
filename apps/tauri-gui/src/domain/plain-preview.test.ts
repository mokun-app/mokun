import { describe, expect, it } from "vitest";
import { plainPreview, titleEchoLength, withoutTitleEcho } from "./plain-preview.js";

describe("plainPreview", () => {
  it("drops list marks and emphasis, keeping the words", () => {
    expect(plainPreview("- Weekdays: **8 to 5**\n- Weekend: _closed_")).toBe(
      "Weekdays: 8 to 5 Weekend: closed"
    );
  });

  it("keeps link text, code text and heading words", () => {
    expect(plainPreview("## Plan\nSee [the docs](https://example.test/a) and `run it`.")).toBe(
      "Plan See the docs and run it."
    );
  });

  it("leaves snake_case words and arithmetic alone", () => {
    expect(plainPreview("use my_var_name for 2 * 3 * 4")).toBe("use my_var_name for 2 * 3 * 4");
  });

  it("passes plain text through", () => {
    expect(plainPreview("Hello there")).toBe("Hello there");
  });
});

describe("withoutTitleEcho", () => {
  it("drops the title and the separator after it", () => {
    expect(withoutTitleEcho("Harbor timetable Here is the plan", "Harbor timetable")).toBe(
      "Here is the plan"
    );
    expect(withoutTitleEcho("Harbor timetable: Here is the plan", "Harbor timetable")).toBe(
      "Here is the plan"
    );
  });

  it("ignores case, punctuation and spacing inside the title", () => {
    expect(withoutTitleEcho("harbor-timetable — ferries run hourly", "Harbor timetable…")).toBe(
      "ferries run hourly"
    );
  });

  it("leaves a preview that merely starts with the same letters", () => {
    expect(withoutTitleEcho("Harbors are busy", "Harbor")).toBe("Harbors are busy");
    expect(withoutTitleEcho("Other text", "Harbor timetable")).toBe("Other text");
  });

  it("is empty when the preview is only the title, and unchanged for an empty title", () => {
    expect(withoutTitleEcho("Harbor timetable", "Harbor timetable")).toBe("");
    expect(withoutTitleEcho("Harbor timetable", "")).toBe("Harbor timetable");
  });

  it("works for unspaced scripts and accents", () => {
    expect(withoutTitleEcho("港の時刻表 今日の便は三本です", "港の時刻表")).toBe(
      "今日の便は三本です"
    );
    expect(withoutTitleEcho("Café Menü Heute gibt es Kuchen", "cafe menü")).toBe(
      "Café Menü Heute gibt es Kuchen"
    );
    expect(withoutTitleEcho("Café Menü Heute gibt es Kuchen", "Café Menü")).toBe(
      "Heute gibt es Kuchen"
    );
  });
});

describe("titleEchoLength", () => {
  it("counts the units to cut from the text", () => {
    expect(titleEchoLength("Harbor timetable: ferries", "Harbor timetable")).toBe(18);
    expect(titleEchoLength("ferries", "Harbor timetable")).toBe(0);
  });
});
