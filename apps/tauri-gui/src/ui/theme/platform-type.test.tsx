import { afterEach, describe, expect, it } from "vitest";
import { applyPlatformType, platformTypeCss } from "./platform-type.js";
import { PROSE_BODY_CLASS, weights } from "./type-roles.js";

const sheet = () => document.getElementById("mokun-platform-type");

afterEach(() => applyPlatformType("macos"));

describe("platformTypeCss", () => {
  it("adds nothing where the bundled type stands", () => {
    expect(platformTypeCss("macos")).toBe("");
    expect(platformTypeCss("linux")).toBe("");
  });

  it("sets every Geist weight one step heavier on Windows, upright and italic", () => {
    const css = platformTypeCss("windows");
    for (const weight of Object.values(weights)) {
      const faces = css
        .split("\n")
        .filter(
          (rule) => rule.includes('"Geist Sans"') && rule.includes(`font-weight: ${weight};`)
        );
      expect(faces).toHaveLength(2);
      for (const face of faces) {
        expect(face).toContain(`"wght" ${weight + 50}`);
      }
    }
  });

  it("takes prose from the system's Palatino Linotype and drops the stroke on Windows", () => {
    const css = platformTypeCss("windows");
    const prose = css.split("\n").filter((rule) => rule.includes('"Mokun Prose Text"'));
    expect(prose).toHaveLength(3);
    expect(prose.every((rule) => rule.includes('local("Palatino Linotype'))).toBe(true);
    expect(prose.every((rule) => rule.includes("size-adjust: 105%"))).toBe(true);
    expect(css).toContain(`.${PROSE_BODY_CLASS} { -webkit-text-stroke: 0;`);
  });
});

describe("applyPlatformType", () => {
  it("puts one stylesheet in on Windows and takes it out elsewhere", () => {
    applyPlatformType("windows");
    applyPlatformType("windows");
    expect(document.querySelectorAll("#mokun-platform-type")).toHaveLength(1);
    expect(sheet()?.textContent).toContain("Palatino Linotype");
    applyPlatformType("linux");
    expect(sheet()).toBeNull();
  });
});
