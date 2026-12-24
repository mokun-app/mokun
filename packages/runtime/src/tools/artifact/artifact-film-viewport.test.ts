import { describe, expect, it } from "vitest";

import { FILM_STAGE_SCRIPT, parseFilmStage } from "./artifact-film-viewport.js";
import { resolveVideoViewport } from "./artifact-video.js";

describe("the viewport a film is shot at", () => {
  it("films a portrait or square stage at its own aspect", () => {
    expect(resolveVideoViewport(undefined, { w: 1080, h: 1920 })).toEqual({
      width: 720,
      height: 1280
    });
    expect(resolveVideoViewport(undefined, { w: 1080, h: 1080 })).toEqual({
      width: 1010,
      height: 1010
    });
    expect(resolveVideoViewport(undefined, { w: 720, h: 900 })).toEqual({
      width: 720,
      height: 900
    });
  });

  it("films a landscape stage at its own aspect, scaled to the caps", () => {
    expect(resolveVideoViewport(undefined, { w: 1920, h: 1080 })).toEqual({
      width: 1280,
      height: 720
    });
    expect(resolveVideoViewport(undefined, { w: 2560, h: 1440 })).toEqual({
      width: 1280,
      height: 720
    });
    expect(resolveVideoViewport(undefined, { w: 1280, h: 720 })).toEqual({
      width: 1280,
      height: 720
    });
  });

  it("keeps the default frame for a page without a stage", () => {
    expect(resolveVideoViewport(undefined, null)).toEqual({ width: 1280, height: 800 });
    expect(resolveVideoViewport()).toEqual({ width: 1280, height: 800 });
    expect(resolveVideoViewport(undefined, { w: 0, h: 500 })).toEqual({ width: 1280, height: 800 });
  });

  it("lets an explicit device win over the stage", () => {
    expect(resolveVideoViewport("phone", { w: 1080, h: 1080 })).toEqual({
      width: 390,
      height: 844
    });
    expect(resolveVideoViewport("desktop", { w: 1080, h: 1920 })).toEqual({
      width: 1280,
      height: 800
    });
    expect(resolveVideoViewport("fit", { w: 1080, h: 1920 })).toEqual({ width: 1280, height: 800 });
  });

  it("scales a big stage down to the edge and pixel caps, keeping the aspect", () => {
    expect(resolveVideoViewport(undefined, { w: 2160, h: 3840 })).toEqual({
      width: 720,
      height: 1280
    });
    expect(resolveVideoViewport(undefined, { w: 1920, h: 1920 })).toEqual({
      width: 1010,
      height: 1010
    });
    expect(resolveVideoViewport(undefined, { w: 600, h: 6000 })).toEqual({
      width: 128,
      height: 1280
    });
  });

  it("rounds every side down to an even number (H.264)", () => {
    expect(resolveVideoViewport(undefined, { w: 801, h: 1001 })).toEqual({
      width: 800,
      height: 1000
    });
    expect(resolveVideoViewport(undefined, { w: 3, h: 5 })).toEqual({ width: 2, height: 4 });
  });

  it("reads the page's answer, nothing else, as a stage", () => {
    expect(parseFilmStage({ w: 1080, h: 1920 })).toEqual({ w: 1080, h: 1920 });
    expect(parseFilmStage(null)).toBeNull();
    expect(parseFilmStage({ w: 0, h: 10 })).toBeNull();
    expect(parseFilmStage({ w: "1080", h: 1920 })).toBeNull();
  });

  it("evaluates as one self-contained expression", () => {
    expect(() => new Function(`return ${FILM_STAGE_SCRIPT}`)).not.toThrow();
  });
});
