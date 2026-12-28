import { afterEach, describe, expect, it } from "vitest";
import {
  resetCapabilitiesCache,
  setCapabilities,
  visibleWidth,
  type ImageProtocol
} from "@earendil-works/pi-tui";

import { HomeHead } from "./home.js";
import { WORDMARK } from "./wordmark.generated.js";

const png = (): Buffer => Buffer.from("iVBORw0KGgo=", "base64");

function head(pictures: ImageProtocol, state: { rows?: number; covered?: boolean } = {}): string[] {
  setCapabilities({ images: pictures, trueColor: true, hyperlinks: true });
  return new HomeHead({
    view: () => {
      throw new Error("the head does not read the chat");
    },
    rows: () => state.rows ?? 36,
    greeting: () => "Good morning",
    folder: () => "~/inventory-api",
    version: "1.0.0",
    notice: () => null,
    pictures: () => pictures,
    covered: () => state.covered ?? false,
    load: png
  }).render(100);
}

afterEach(() => resetCapabilitiesCache());

describe("HomeHead", () => {
  it("shows the wordmark as a picture where the terminal can", () => {
    expect(head("iterm2").join("")).toContain("\x1b]1337;File=");
    expect(head("kitty").join("")).toContain("\x1b_G");
  });

  it("draws it in dots without pictures and under a panel", () => {
    const longest = WORDMARK.at(-1)!;
    expect(head(null).join("\n")).toContain(longest);
    const covered = head("iterm2", { covered: true }).join("\n");
    expect(covered).toContain(longest);
    expect(covered).not.toContain("\x1b]1337");
  });

  it("writes the plain name when the window is too low", () => {
    const lines = head("iterm2", { rows: 20 });
    expect(lines.join("\n")).toContain("mokun");
    expect(lines.join("\n")).not.toContain("\x1b]1337");
    expect(Math.max(...lines.map((line) => visibleWidth(line)))).toBeLessThanOrEqual(100);
  });
});
