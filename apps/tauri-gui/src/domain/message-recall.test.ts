import { describe, expect, it } from "vitest";
import { recallHistory, recallStep } from "./message-recall.js";

const sent = (...texts: string[]) => texts.map((text, index) => ({ id: `m${index}`, text }));

describe("recallHistory", () => {
  it("leaves out empty messages and direct repeats, not later ones", () => {
    const history = recallHistory(sent("plant beans", "  ", "plant beans", "water", "plant beans"));
    expect(history.map((entry) => entry.text)).toEqual(["plant beans", "water", "plant beans"]);
  });

  it("keeps cut messages whose previews read alike", () => {
    const cut = { text: "A long list", textDeferred: true };
    expect(
      recallHistory([
        { id: "a", ...cut },
        { id: "b", ...cut }
      ])
    ).toHaveLength(2);
  });
});

describe("recallStep", () => {
  it("starts at the newest from the empty field, upwards only", () => {
    expect(recallStep(3, null, "", "older")).toBe(2);
    expect(recallStep(3, null, "", "newer")).toBeNull();
    expect(recallStep(0, null, "", "older")).toBeNull();
  });

  it("goes back to the oldest and forward to the empty field", () => {
    expect(recallStep(3, { index: 2, text: "c" }, "c", "older")).toBe(1);
    expect(recallStep(3, { index: 0, text: "a" }, "a", "older")).toBe(0);
    expect(recallStep(3, { index: 1, text: "b" }, "b", "newer")).toBe(2);
    expect(recallStep(3, { index: 2, text: "c" }, "c", "newer")).toBe("empty");
  });

  it("leaves the arrows to the caret once the text was edited", () => {
    expect(recallStep(3, { index: 2, text: "c" }, "c!", "older")).toBeNull();
    expect(recallStep(3, null, "typed", "older")).toBeNull();
  });
});
