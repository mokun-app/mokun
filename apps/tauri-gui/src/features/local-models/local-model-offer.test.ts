import { describe, expect, it } from "vitest";
import {
  emptyLibrary,
  engineOff,
  otherAppsModel,
  ownModel,
  runningDownload,
  smallerSuggestion,
  standardFolder,
  suggestion
} from "../../test/fixtures/local-models.js";
import {
  engineStateLine,
  lacksSpace,
  localModelOffer,
  memoryReason,
  suggestionReasons
} from "./local-model-offer.js";

const offer = (patch: Partial<Parameters<typeof localModelOffer>[0]>) =>
  localModelOffer({
    status: engineOff,
    library: emptyLibrary,
    arriving: null,
    inUse: null,
    prefersSmaller: false,
    ...patch
  });

describe("localModelOffer", () => {
  it("shows nothing without the engine and before the first answer", () => {
    expect(offer({ status: null })).toBeNull();
    expect(
      offer({ status: { phase: "off", downloads: [], account: { state: "signed-out" } } })
    ).toBeNull();
  });

  it("puts a download before a finished model, and a model before the suggestion", () => {
    const library = { ...emptyLibrary, models: [ownModel] };
    const status = { ...engineOff, downloads: [runningDownload] };
    expect(offer({ status, library })).toEqual({ kind: "downloading", download: runningDownload });
    expect(offer({ library })).toEqual({ kind: "installed", model: ownModel, inUse: false });
    expect(offer({ library, inUse: ownModel.id })).toMatchObject({ inUse: true });
    expect(offer({})).toEqual({ kind: "suggested", suggestion });
  });

  it("keeps a download that just finished until the library knows the model", () => {
    expect(offer({ arriving: runningDownload })?.kind).toBe("downloading");
  });

  it("does not take another app's model for one that is set up", () => {
    const library = { ...emptyLibrary, models: [otherAppsModel] };
    expect(offer({ library })?.kind).toBe("suggested");
  });

  it("offers the smaller one on request, and stays with the best where there is none", () => {
    expect(offer({ prefersSmaller: true })).toMatchObject({ suggestion: smallerSuggestion });
    const status = {
      ...engineOff,
      suggestions: { phase: "ready", complete: false, best: suggestion }
    } as const;
    expect(offer({ status, prefersSmaller: true })).toMatchObject({ suggestion });
  });

  it("tells a hub that does not answer from a computer no good model fits", () => {
    expect(offer({ status: { ...engineOff, suggestions: { phase: "failed" } } })?.kind).toBe(
      "unreachable"
    );
    expect(
      offer({ status: { ...engineOff, suggestions: { phase: "ready", complete: true } } })?.kind
    ).toBe("none");
  });
});

describe("the reasons for a suggestion", () => {
  it("names only what is known", () => {
    expect(suggestionReasons(suggestion).map((reason) => reason.title)).toEqual([
      "Strength",
      "Quality",
      "Speed",
      "On disk"
    ]);
    const { bits: _bits, tokensPerSecond: _speed, ...unknown } = suggestion;
    expect(suggestionReasons({ ...unknown, tests: 0 }).map((reason) => reason.title)).toEqual([
      "On disk"
    ]);
  });

  it("counts memory for the model and the conversation apart", () => {
    const text = memoryReason(suggestion);
    expect(text).toContain("24\u00A0GB");
    expect(text).toContain("200 pages");
    expect(text).toContain("5\u00A0GB");
  });

  it("sees a drive that is too full", () => {
    const folders = [{ ...standardFolder, freeBytes: suggestion.downloadBytes - 1 }];
    expect(lacksSpace(suggestion, { ...emptyLibrary, folders })).toBe(true);
    expect(lacksSpace(suggestion, emptyLibrary)).toBe(false);
    expect(lacksSpace(suggestion, null)).toBe(false);
  });
});

describe("engineStateLine", () => {
  const library = { ...emptyLibrary, models: [ownModel] };

  it("is silent while nothing is loaded", () => {
    expect(engineStateLine(engineOff, library)).toBeNull();
    expect(engineStateLine(null, library)).toBeNull();
  });

  it("says why a model did not start, and that another chat comes first", () => {
    const failed = {
      ...engineOff,
      phase: "failed",
      model: ownModel.id,
      failureText: "The file is damaged."
    } as const;
    expect(engineStateLine(failed, library)).toEqual({
      tone: "failed",
      text: "The file is damaged."
    });
    const waiting = { ...engineOff, phase: "waiting", model: ownModel.id } as const;
    expect(engineStateLine(waiting, library)?.text).toContain("another chat");
  });

  it("tells that it loads and the memory a loaded one takes", () => {
    const loading = { ...engineOff, phase: "loading", model: ownModel.id } as const;
    expect(engineStateLine(loading, library)).toMatchObject({ tone: "working" });
    const loadingText = "Little memory is free.";
    expect(engineStateLine({ ...loading, loadingText }, library)?.text).toBe(loadingText);
    expect(engineStateLine({ ...engineOff, phase: "ready", usedMiB: 29_700 }, library)?.text).toBe(
      "Loaded · 29\u00A0GB of 64\u00A0GB memory"
    );
  });
});
