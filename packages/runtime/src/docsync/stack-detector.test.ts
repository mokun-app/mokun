import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { detectTechStack } from "./stack-detector.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("detectTechStack", () => {
  it("detects tracked tech from package.json", async () => {
    const workspaceRoot = await makeTempDir("mokun-docsync-detect-");
    await writeFile(
      path.join(workspaceRoot, "package.json"),
      JSON.stringify({
        dependencies: {
          react: "^19.1.0",
          next: "15.2.1"
        },
        devDependencies: {
          typescript: "~5.8.3"
        }
      }),
      "utf8"
    );

    const detected = await detectTechStack(workspaceRoot, ["react", "next", "typescript"]);
    expect(detected.find((item) => item.tech === "react")?.version).toBe("19.1.0");
    expect(detected.find((item) => item.tech === "next")?.version).toBe("15.2.1");
    expect(detected.find((item) => item.tech === "typescript")?.version).toBe("5.8.3");
  });

  it("tracks only the techs that have a doc source, whatever the manifest lists", async () => {
    const workspaceRoot = await makeTempDir("mokun-docsync-detect-");
    await writeFile(
      path.join(workspaceRoot, "package.json"),
      JSON.stringify({ dependencies: { react: "19.1.0", vue: "3.5.0" } }),
      "utf8"
    );
    expect(await detectTechStack(workspaceRoot, ["vue"])).toEqual([
      { tech: "vue", version: "3.5.0" }
    ]);
    expect(await detectTechStack(workspaceRoot, [])).toEqual([]);
  });
});
