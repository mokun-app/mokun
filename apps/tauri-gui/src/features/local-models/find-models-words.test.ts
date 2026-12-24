import { describe, expect, it } from "vitest";
import {
  emptyLibrary,
  makers,
  repository,
  searchRows,
  standardFolder
} from "../../test/fixtures/local-models.js";
import {
  abilitiesOf,
  factsOf,
  originText,
  usageText,
  versionAction,
  versionName,
  versionNote
} from "./find-models-words.js";
import type { ModelMakers } from "./use-model-makers.js";

const version = (name: string) => repository.versions.find((row) => row.version === name)!;

describe("find-models-words", () => {
  it("names a version by its quality, and in the full list by its exact step", () => {
    expect(versionName(version("Q5_K_M"), false)).toBe("Balanced, Q5");
    expect(versionName(version("Q5_K_M"), true)).toBe("Balanced, Q5_K_M");
  });

  it("puts what is here before a recommendation", () => {
    expect(versionNote({ ...version("Q6_K"), installed: true }, true)).toBe("Already here");
    expect(versionNote(version("Q6_K"), true)).toMatch(/^Recommended for/);
  });

  it("tells who made a model and when, as far as that is known", () => {
    const learned: ModelMakers = {
      known: new Map(makers.map((maker) => [maker.id, maker])),
      learn: () => undefined
    };
    const now = Date.parse("2026-12-20");
    expect(originText(searchRows[0]!, learned, now)).toBe("Heron Labs · 5 months ago");
    expect(originText(searchRows[2]!, learned, now)).toBe("plover");
    expect(originText({ ...searchRows[2]!, maker: "" }, learned, now)).toBe("");
  });

  it("leaves out facts nobody stated", () => {
    expect(factsOf(searchRows[0]!).map(({ value }) => value)).toEqual([
      "30B",
      "heronmoe",
      "262K",
      "Apache 2.0"
    ]);
    expect(factsOf(searchRows[2]!)).toEqual([]);
    expect(abilitiesOf(searchRows[1]!).map(({ id }) => id)).toEqual(["tools"]);
  });

  it("says how many people use the files, without likes nobody gave", () => {
    const now = Date.parse("2026-11-08T08:00:00Z");
    const [heron] = searchRows[0]!.packings;
    expect(usageText(heron!, now)).toBe(
      "240K downloads last month · 1.2K likes · Updated 6 days ago"
    );
    expect(usageText({ ...heron!, likes: 0, updatedAt: "soon" }, now)).toBe(
      "240K downloads last month"
    );
  });

  it("warns about a model that is too large and still lets it be downloaded", () => {
    const action = versionAction(version("F16"), emptyLibrary, false);
    expect(action).toMatchObject({ label: "Download anyway", warns: true, enabled: true });
    expect(action.hint).toMatch(/62.GB/);
  });

  it("says when a model that fits would answer slowly", () => {
    const action = versionAction({ ...version("Q6_K"), slow: true }, emptyLibrary, false);
    expect(action).toMatchObject({ hint: "Answers slowly on this computer.", enabled: true });
  });

  it("does not start what the drive has no room for, what is here, or what is on its way", () => {
    const folders = [{ ...standardFolder, freeBytes: 1_000_000_000 }];
    const full = versionAction(version("Q6_K"), { ...emptyLibrary, folders }, false);
    expect(full.enabled).toBe(false);
    expect(full.hint).toMatch(/25.GB/);
    expect(
      versionAction({ ...version("Q6_K"), installed: true }, emptyLibrary, false)
    ).toMatchObject({ label: "Already here", enabled: false, hint: null });
    expect(versionAction(version("Q6_K"), emptyLibrary, true)).toMatchObject({
      label: "Downloading",
      enabled: false
    });
    expect(versionAction(null, emptyLibrary, false).enabled).toBe(false);
  });
});
