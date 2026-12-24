import { describe, expect, it, beforeEach } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { workspaceAssetIntegrationCheck } from "./workspace-asset-integration-check.js";

describe("workspaceAssetIntegrationCheck", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await makeTempDir("mokun-asset-");
    await mkdir(path.join(tmpDir, ".mokun", "search-cache"), { recursive: true });
    await mkdir(path.join(tmpDir, "js"), { recursive: true });
  });

  it("does not read search queries: a cached query never decides the result", async () => {
    await writeFile(
      path.join(tmpDir, ".mokun", "search-cache", "q.json"),
      JSON.stringify({ query: "free tileset png pack", results: [] }),
      "utf8"
    );
    await writeFile(path.join(tmpDir, "js", "game.js"), `const state = { ready: true };`, "utf8");

    const raw = await workspaceAssetIntegrationCheck(tmpDir, { paths: ["js/game.js"] });
    const result = JSON.parse(raw) as { success: boolean; findings: unknown[] };

    expect(result.success).toBe(true);
    expect(result.findings).toHaveLength(0);
  });

  it("passes a Node CLI whose docs folder holds a screenshot", async () => {
    await mkdir(path.join(tmpDir, "docs"), { recursive: true });
    await mkdir(path.join(tmpDir, "bin"), { recursive: true });
    await writeFile(path.join(tmpDir, "docs", "screenshot.png"), "fake", "utf8");
    await writeFile(path.join(tmpDir, "bin", "cli.js"), `console.log("hello");`, "utf8");

    const raw = await workspaceAssetIntegrationCheck(tmpDir, { paths: ["bin/cli.js"] });
    const result = JSON.parse(raw) as { success: boolean };

    expect(result.success).toBe(true);
  });

  it("passes a Node CLI with an image outside docs when no page or canvas could load it", async () => {
    await mkdir(path.join(tmpDir, "fixtures"), { recursive: true });
    await writeFile(path.join(tmpDir, "fixtures", "sample.png"), "fake", "utf8");
    await writeFile(path.join(tmpDir, "js", "cli.js"), `console.log("x");`, "utf8");

    const raw = await workspaceAssetIntegrationCheck(tmpDir, { paths: ["js/cli.js"] });

    expect((JSON.parse(raw) as { success: boolean }).success).toBe(true);
  });

  it("flags images on disk without drawImage wiring", async () => {
    await mkdir(path.join(tmpDir, "assets"), { recursive: true });
    await writeFile(path.join(tmpDir, "assets", "tower.png"), "fake", "utf8");
    await writeFile(
      path.join(tmpDir, "js", "game.js"),
      `const ctx = canvas.getContext("2d");
ctx.fillText("tower", 0, 0);`,
      "utf8"
    );

    const raw = await workspaceAssetIntegrationCheck(tmpDir, { paths: ["js/game.js"] });
    const result = JSON.parse(raw) as { success: boolean; findings: Array<{ message: string }> };

    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.message.includes("no image-loading code"))).toBe(true);
  });

  it("passes when images are referenced with drawImage", async () => {
    await mkdir(path.join(tmpDir, "assets"), { recursive: true });
    await writeFile(path.join(tmpDir, "assets", "tower.png"), "fake", "utf8");
    await writeFile(
      path.join(tmpDir, "js", "game.js"),
      `const img = new Image();
img.src = "assets/tower.png";
ctx.drawImage(img, 0, 0);`,
      "utf8"
    );

    const raw = await workspaceAssetIntegrationCheck(tmpDir, { paths: ["js/game.js"] });
    const result = JSON.parse(raw) as { success: boolean };

    expect(result.success).toBe(true);
  });

  it("passes when a static site wires images via <img src>", async () => {
    await mkdir(path.join(tmpDir, "assets"), { recursive: true });
    await writeFile(path.join(tmpDir, "assets", "x.png"), "fake", "utf8");
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!doctype html><html><body><img src="assets/x.png" alt="x"></body></html>`,
      "utf8"
    );

    const raw = await workspaceAssetIntegrationCheck(tmpDir, { paths: ["index.html"] });
    const result = JSON.parse(raw) as { success: boolean };

    expect(result.success).toBe(true);
  });

  it("fails when images exist on disk with zero load-path references", async () => {
    await mkdir(path.join(tmpDir, "assets"), { recursive: true });
    await writeFile(path.join(tmpDir, "assets", "hero.png"), "fake", "utf8");
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!doctype html><html><body><h1>Hello</h1></body></html>`,
      "utf8"
    );

    const raw = await workspaceAssetIntegrationCheck(tmpDir, { paths: ["index.html"] });
    const result = JSON.parse(raw) as { success: boolean; findings: Array<{ message: string }> };

    expect(result.success).toBe(false);
    expect(result.findings.some((f) => f.message.includes("no image-loading code"))).toBe(true);
  });

  it("treats CSS url(), mask-image, and SVG use as image wiring", async () => {
    await mkdir(path.join(tmpDir, "assets"), { recursive: true });
    await mkdir(path.join(tmpDir, "css"), { recursive: true });
    await writeFile(path.join(tmpDir, "assets", "texture.svg"), "<svg></svg>", "utf8");
    await writeFile(
      path.join(tmpDir, "css", "theme.css"),
      `.hero { background-image: url("../assets/texture.svg"); }
.mask { mask-image: url("../assets/texture.svg"); }`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!doctype html><html><body>
<svg><use href="assets/texture.svg#icon"></use></svg>
<link rel="stylesheet" href="css/theme.css">
</body></html>`,
      "utf8"
    );

    const raw = await workspaceAssetIntegrationCheck(tmpDir, { paths: ["index.html"] });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ message: string }>;
    };

    expect(result.success).toBe(true);
    expect(result.findings.some((f) => f.message.includes("no image-loading code"))).toBe(false);
  });
});
