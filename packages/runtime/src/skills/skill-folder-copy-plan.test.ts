import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { planFolderCopy, skillFolderFiles } from "./skill-folder-copy-plan.js";

const DEST = path.join("/chat", "artifacts", "report", "report.html");

describe("planFolderCopy", () => {
  it("renames the entry page to the named file and lands the rest beside it, markdown behind", () => {
    const pairs = planFolderCopy(
      ["example.html", "GUIDE.md", "assets/logo.png", "styles.css"],
      "templates/report",
      DEST,
      false
    );
    expect(pairs).toEqual([
      { from: "example.html", to: DEST },
      {
        from: "assets/logo.png",
        to: path.join("/chat", "artifacts", "report", "assets", "logo.png")
      },
      { from: "styles.css", to: path.join("/chat", "artifacts", "report", "styles.css") }
    ]);
  });

  it("keeps every file in place when the destination is a folder", () => {
    const folder = path.join("/chat", "artifacts", "report");
    expect(
      planFolderCopy(["example.html", "GUIDE.md"], "templates/report", folder, true).map(
        (pair) => pair.to
      )
    ).toEqual([path.join(folder, "example.html"), path.join(folder, "GUIDE.md")]);
  });

  it("copies as a folder when the folder holds no page of the target's extension", () => {
    const pairs = planFolderCopy(["data.json"], "templates/report", DEST, false);
    expect(pairs).toEqual([{ from: "data.json", to: path.join(DEST, "data.json") }]);
  });

  it("prefers example, then index, then the only page, and asks when it cannot tell", () => {
    expect(planFolderCopy(["a.html", "index.html"], "t", DEST, false)[0]!.from).toBe("index.html");
    expect(
      planFolderCopy(["a.html", "index.html", "example.html"], "t", DEST, false)[0]!.from
    ).toBe("example.html");
    expect(planFolderCopy(["only.html"], "t", DEST, false)[0]!.from).toBe("only.html");
    expect(() => planFolderCopy(["a.html", "b.html"], "templates/t", DEST, false)).toThrow(
      /several \.html pages/
    );
  });
});

describe("skillFolderFiles", () => {
  it("lists nested files relative to the package and skips noise and escaping links", () => {
    const root = makeTempDirSync("skill-folder-files-");
    const outside = makeTempDirSync("skill-folder-outside-");
    const folder = path.join(root, "templates", "x");
    mkdirSync(path.join(folder, "assets"), { recursive: true });
    mkdirSync(path.join(folder, "node_modules"), { recursive: true });
    writeFileSync(path.join(folder, "example.html"), "<p/>");
    writeFileSync(path.join(folder, "assets", "a.png"), "a");
    writeFileSync(path.join(folder, ".DS_Store"), "x");
    writeFileSync(path.join(folder, "node_modules", "m.js"), "m");
    writeFileSync(path.join(outside, "secret.txt"), "s");
    symlinkSync(path.join(outside, "secret.txt"), path.join(folder, "leak.txt"));

    expect(skillFolderFiles(root, "templates/x").sort()).toEqual([
      "templates/x/assets/a.png",
      "templates/x/example.html"
    ]);
  });
});
