import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetCapabilitiesCache, setCapabilities } from "@earendil-works/pi-tui";

import { apngFrames } from "./apng.js";
import { Pet } from "./pet.js";
import { PictureLayer } from "./picture.js";

const asset = (pose: string) =>
  readFileSync(new URL(`../../assets/pet/${pose}.png`, import.meta.url));

function pet(images: "kitty" | "iterm2", mood: () => string) {
  setCapabilities({ images, trueColor: true, hyperlinks: true });
  const loaded: string[] = [];
  const component = new Pet({
    protocol: images,
    mood,
    redraw: () => {},
    covered: () => false,
    load: (pose) => (loaded.push(pose), asset(pose))
  });
  return { component, loaded };
}

afterEach(() => resetCapabilitiesCache());

describe("apngFrames", () => {
  it("cuts an animation into complete stills with its frame time", () => {
    const { frames, delayMs } = apngFrames(asset("working"));
    expect(frames.length).toBeGreaterThan(10);
    expect(delayMs).toBe(80);
    for (const frame of frames) {
      expect(frame.toString("latin1", 12, 16)).toBe("IHDR");
      expect(frame.includes("acTL")).toBe(false);
      expect(frame.toString("latin1", frame.length - 8, frame.length - 4)).toBe("IEND");
    }
  });
});

describe("Pet", () => {
  it("follows the runtime's mood and celebrates a settled run", () => {
    vi.useFakeTimers();
    let mood = "working";
    const { component, loaded } = pet("iterm2", () => mood);
    component.render(100);
    mood = "idle";
    component.render(100);
    vi.advanceTimersByTime(3_000);
    component.render(100);
    component.stop();
    vi.useRealTimers();
    expect(loaded).toEqual(["working", "celebrating", "idle"]);
  });

  it("hands iTerm2 the whole animation, even in full screen, and Kitty one frame", () => {
    const sent = (images: "kitty" | "iterm2") => {
      const { component } = pet(images, () => "idle");
      // Full screen mode reports iTerm2 as having no pictures.
      if (images === "iterm2") setCapabilities({ images: null, trueColor: true, hyperlinks: true });
      const lines = component.render(100);
      component.stop();
      return new PictureLayer().draw(lines.join(""));
    };
    expect(sent("iterm2")).toContain("\x1b]1337;File=");
    expect(sent("kitty")).toContain("\x1b_G");
    expect(sent("iterm2").length).toBeGreaterThan(sent("kitty").length * 5);
  });
});
