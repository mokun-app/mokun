import { describe, expect, it } from "vitest";
import { liveSkillNames } from "./composer-skills.js";

describe("liveSkillNames", () => {
  it("reads the runtime's active skill names and ignores anything else", () => {
    expect(
      liveSkillNames([
        { id: "a", name: "Alpha" },
        { id: "b", name: "Beta" }
      ])
    ).toEqual(["Alpha", "Beta"]);
    expect(liveSkillNames(undefined)).toEqual([]);
    expect(liveSkillNames("x")).toEqual([]);
    expect(liveSkillNames([null, 3, { id: "c" }, { name: "" }])).toEqual([]);
  });
});
