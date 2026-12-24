import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { clearEmptyFilesAt } from "./misplaced-file.js";

describe("clearEmptyFilesAt", () => {
  it("makes room for a directory where an empty file stands", () => {
    const root = makeTempDirSync("mokun-misplaced-");
    const secrets = path.join(root, "secrets");
    writeFileSync(secrets, "");

    clearEmptyFilesAt([secrets, path.join(secrets, "below"), path.join(root, "missing")]);

    mkdirSync(path.join(secrets, "local-engine"), { recursive: true });
    expect(existsSync(path.join(secrets, "local-engine"))).toBe(true);
  });

  it("leaves a file with content, a directory and a link alone", () => {
    const root = makeTempDirSync("mokun-misplaced-");
    const [full, directory, target, link] = ["full", "directory", "target", "link"].map((name) =>
      path.join(root, name)
    ) as [string, string, string, string];
    writeFileSync(full, "kept");
    mkdirSync(directory);
    writeFileSync(target, "");
    symlinkSync(target, link);

    clearEmptyFilesAt([full, directory, link]);

    expect(readFileSync(full, "utf8")).toBe("kept");
    expect([directory, target, link].map((entry) => existsSync(entry))).toEqual([true, true, true]);
  });
});
