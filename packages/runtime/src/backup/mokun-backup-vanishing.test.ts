import type * as FsPromises from "node:fs/promises";
import path from "node:path";
import { writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { exportMokunBackup } from "./mokun-backup.js";

// A file that is gone between the folder listing and its copy.
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  return {
    ...actual,
    copyFile: async (source: string, dest: string) => {
      if (source.endsWith("scratch.tmp")) await actual.rm(source);
      await actual.copyFile(source, dest);
    }
  };
});

describe("export while the app keeps running", () => {
  it("leaves out a file that vanished instead of failing", async () => {
    const configDir = await makeTempDir("mokun-vanish-src-");
    writeFileSync(path.join(configDir, "scratch.tmp"), "short-lived");
    writeFileSync(path.join(configDir, "kept.txt"), "invented");
    const destinationPath = path.join(await makeTempDir("mokun-vanish-zip-"), "backup.zip");

    const result = await exportMokunBackup({ configDir, destinationPath });

    expect(result.fileCount).toBe(2); // kept.txt and the manifest
  });
});
