import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { looseArtifactFiles } from "./artifact-loose-files.js";

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

describe("looseArtifactFiles", () => {
  it("follows page and stylesheet references inside the area and nothing else", () => {
    const root = realpathSync(makeTempDirSync("mokun-loose-"));
    write(
      path.join(root, "a.html"),
      '<link rel="stylesheet" href="css/site.css"><img src="100%.png"><img src="../secret.png"><img src="https://x.example/y.png">'
    );
    write(path.join(root, "css", "site.css"), "body{background:url(../bg.svg)}");
    write(path.join(root, "bg.svg"), "<svg/>");
    write(path.join(root, "100%.png"), "png");
    write(path.join(path.dirname(root), "secret.png"), "no");
    write(path.join(root, ".hidden", "x.png"), "no");

    const files = looseArtifactFiles(path.join(root, "a.html"), root).map((file) =>
      path.relative(root, file)
    );
    expect(files.sort()).toEqual(["100%.png", "a.html", "bg.svg", path.join("css", "site.css")]);
  });

  it("stops at the file cap even when one page names far more files", () => {
    const root = realpathSync(makeTempDirSync("mokun-loose-"));
    const names = Array.from({ length: 650 }, (_, i) => `img/${i}.png`);
    write(path.join(root, "a.html"), names.map((name) => `<img src="${name}">`).join(""));
    for (const name of names) write(path.join(root, name), "png");
    expect(looseArtifactFiles(path.join(root, "a.html"), root)).toHaveLength(500);
  });
});
