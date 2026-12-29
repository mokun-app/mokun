import { describe, expect, it } from "vitest";

import { Preview, type DraftPicture } from "./preview.js";

/** The head of a PNG of this size, which is all the preview reads. */
function png(width: number, height: number): DraftPicture {
  const bytes = Buffer.alloc(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return { bytes, mime: "image/png" };
}

describe("Preview", () => {
  it("keeps a tall picture as low as a wide one", () => {
    const rows = (picture: DraftPicture) =>
      new Preview(
        () => "iterm2",
        () => picture
      ).render(80).length;
    expect(rows(png(300, 3_000))).toBeLessThanOrEqual(8);
    expect(rows(png(3_000, 300))).toBeLessThanOrEqual(8);
  });

  it("shows nothing without a picture, a terminal for it, or a type that terminal takes", () => {
    const jpeg = { ...png(10, 10), mime: "image/jpeg" };
    const shows = (protocol: "kitty" | null, picture?: DraftPicture) =>
      new Preview(
        () => protocol,
        () => picture
      ).shows();
    expect(shows("kitty")).toBe(false);
    expect(shows(null, png(10, 10))).toBe(false);
    expect(shows("kitty", jpeg)).toBe(false);
    expect(shows("kitty", png(10, 10))).toBe(true);
  });
});
