import { afterEach, describe, expect, it } from "vitest";
import {
  resetCapabilitiesCache,
  setCapabilities,
  visibleWidth,
  type ImageProtocol
} from "@earendil-works/pi-tui";

import { HomeHead } from "./home.js";
import { PictureLayer } from "./picture.js";
import { WORDMARK } from "./wordmark.generated.js";

const png = (): Buffer => Buffer.from("iVBORw0KGgo=", "base64");

function head(
  pictures: ImageProtocol,
  state: { rows?: number; covered?: boolean; preview?: string[] } = {}
): string[] {
  setCapabilities({ images: pictures, trueColor: true, hyperlinks: true });
  const lines = new HomeHead({
    view: () => {
      throw new Error("the head does not read the chat");
    },
    rows: () => state.rows ?? 36,
    greeting: () => "Good morning",
    folder: () => "~/inventory-api",
    version: "1.0.0",
    mcpFailing: () => null,
    notice: () => null,
    pictures: () => pictures,
    covered: () => state.covered ?? false,
    preview: () => state.preview ?? [],
    load: png
  }).render(100);
  return new PictureLayer().draw(lines.join("\n")).split("\n");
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

  it("gives the wordmark's room to a picture that goes with the message", () => {
    const rows = head("iterm2", { preview: ["the picture", ""] });
    expect(rows.at(-2)).toBe("the picture");
    expect(rows.join("\n")).not.toContain("\x1b]1337");
  });

  it("writes the plain name when the window is too low", () => {
    const lines = head("iterm2", { rows: 20 });
    expect(lines.join("\n")).toContain("mokun");
    expect(lines.join("\n")).not.toContain("\x1b]1337");
    expect(Math.max(...lines.map((line) => visibleWidth(line)))).toBeLessThanOrEqual(100);
  });
});
