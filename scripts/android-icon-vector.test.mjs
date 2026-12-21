import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "./design/generate-palette.mjs";
import { androidIconLayers, readShapes, writeAndroidIcons } from "./lib/android-icon-vector.mjs";

const drawing = readFileSync(
  path.join(REPO_ROOT, "marketing/mokun_website/assets/img/hand/app-icon.svg"),
  "utf8"
);

describe("android icon vectors", () => {
  it("reads every cup shape with its fill and group transforms", () => {
    const shapes = readShapes(drawing);
    expect(shapes.length).toBeGreaterThan(30);
    expect(shapes[0].transforms).toHaveLength(2);
    expect(shapes.every((s) => /^#[0-9a-f]{6}$/i.test(s.fill) && s.pathData.length > 0)).toBe(true);
  });

  it("draws a circle as an arc path, not a missing shape", () => {
    const svg =
      '<svg><rect width="1" height="1" fill="#112233"/><circle cx="5" cy="5" r="2" style="fill: #FFFFFF"/></svg>';
    expect(readShapes(svg)[0].pathData).toBe("M3,5a2,2 0 1,0 4,0a2,2 0 1,0 -4,0z");
  });

  it("keeps the cup inside the adaptive safe zone and the tile colour as background", () => {
    const layers = androidIconLayers(drawing);
    expect(layers.background).toBe("#FFEBA06A");
    expect(layers.foreground).toContain('android:scaleX="0.6"');
    expect(layers.monochrome).toContain("#FF000000");
    expect(layers.notification).toContain('android:width="24dp"');
  });

  it("refuses a drawing without a tile", () => {
    expect(() => androidIconLayers("<svg><path d='M0,0' style='fill:#000000'/></svg>")).toThrow(
      /tile/
    );
  });

  it("writes the five resource files", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "android-icons-"));
    try {
      const written = writeAndroidIcons(drawing, dir);
      expect(written).toHaveLength(5);
      expect(readdirSync(path.join(dir, "drawable")).sort()).toEqual([
        "ic_launcher_foreground.xml",
        "ic_launcher_monochrome.xml",
        "ic_notification.xml"
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
