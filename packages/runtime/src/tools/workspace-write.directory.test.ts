import { describe, expect, it } from "vitest";
import path from "node:path";
import { WorkspaceWriteTools } from "./workspace-write.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("workspace-write directory guard", () => {
  it("refuses to write when path is a directory", async () => {
    const root = makeTempDirSync("mokun-write-dir-");
    const dirPath = path.join(root, "src", "foo.ts");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(dirPath, { recursive: true });
    const tools = new WorkspaceWriteTools(root);
    await expect(tools.create("src/foo.ts", "export {}")).rejects.toThrow(/directory, not a file/);
  });
});
