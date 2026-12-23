import { describe, expect, it } from "vitest";
import { repository, setupOf } from "../../test/fixtures/local-models.js";
import {
  idleSteps,
  idleText,
  layerSteps,
  lengthSteps,
  lengthText,
  neededText,
  overMiB,
  setupVerdict,
  shortTokens,
  temperatureSteps,
  versionName
} from "./local-model-setup-text.js";

const plain = (text: string): string => text.replaceAll("\u00A0", " ");

describe("customizing a local model", () => {
  it("offers lengths in whole steps, the current one among them", () => {
    const steps = lengthSteps(setupOf(), 100_000);
    expect(steps[0]).toBe(32_768);
    expect(steps.at(-1)).toBe(262_144);
    expect(steps).toEqual(expect.arrayContaining([65_536, 100_000, 131_072]));
    expect(steps.filter((tokens) => tokens % 4096 !== 0)).toEqual([100_000]);
    expect(new Set(steps).size).toBe(steps.length);
  });

  it("says a length in pages and tokens", () => {
    expect(lengthText(131_072)).toBe("About 200 pages, 131k tokens");
    expect(shortTokens(1_048_576)).toBe("1M");
  });

  it("offers the chosen value beside the usual ones", () => {
    expect(idleSteps(setupOf({ idleMinutes: 7 }))).toEqual([5, 7, 10, 30, 60, 240, 0]);
    expect(layerSteps(48, 30)).toEqual([36, 30, 24, 12, 0]);
    expect(temperatureSteps(0.65)).toContain(0.65);
    expect([0, 10, 240].map(idleText)).toEqual(["Never", "After 10 min", "After 4 h"]);
  });

  it("names what a model needs and what is too much", () => {
    const fitting = setupOf().need!;
    expect(overMiB(fitting)).toBe(0);
    expect(plain(neededText(fitting, 65_536))).toBe("29 GB of 64 GB");
    const loaded = setupOf({ tableOnDisk: false, contextTokens: 262_144 }).need!;
    expect(plain(neededText(loaded, 65_536))).toBe("Needs 54 GB, 6.4 GB too much");
  });

  it("names the action by what it does", () => {
    const version = repository.versions.find((row) => row.version === "Q4_K_M")!;
    expect(versionName(version)).toBe("Compact, Q4");
    expect(setupVerdict(null, false).action).toBe("Apply");
    expect(setupVerdict(version, false).action).toBe("Download");
    expect(setupVerdict(null, true)).toMatchObject({ action: "Apply anyway", doubtful: true });
    expect(setupVerdict(version, true).action).toBe("Download anyway");
  });
});
