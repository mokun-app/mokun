import { describe, expect, it } from "vitest";
import {
  emptyLibrary,
  repository,
  searchRows,
  standardFolder
} from "../../test/fixtures/local-models.js";
import { repositoryFacts, versionAction, versionName, versionNote } from "./find-models-words.js";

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

  it("leaves out facts nobody stated", () => {
    expect(repositoryFacts(searchRows[0]!, repository)).toBe(
      "Packed by acme · 262k context · Apache 2.0"
    );
    expect(repositoryFacts(searchRows[2]!, null)).toBe("Packed by bolt");
  });

  it("warns about a model that is too large and still lets it be downloaded", () => {
    const action = versionAction(version("F16"), emptyLibrary, false);
    expect(action).toMatchObject({ label: "Download anyway", warns: true, enabled: true });
    expect(action.hint).toMatch(/62.GB/);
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
