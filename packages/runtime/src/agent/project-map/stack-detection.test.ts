import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { detectWorkspaceStack, projectMapProfileFromStackId } from "./stack-detection.js";

describe("stack-detection project-map profile", () => {
  it("maps bootstrap stack ids to project-map profiles", () => {
    expect(projectMapProfileFromStackId("next-prisma")).toBe("nextjs-app-router");
    expect(projectMapProfileFromStackId("django")).toBe("django");
    expect(projectMapProfileFromStackId("vanilla-web")).toBe("vanilla-web");
  });

  it("reads the stack from the manifests on disk", async () => {
    const root = await makeTempDir("mokun-stack-detect-");
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { express: "5.0.0" } }),
      "utf8"
    );
    expect(await detectWorkspaceStack(root)).toBe("express-api");
  });

  it("detects no framework in an empty folder", async () => {
    const root = await makeTempDir("mokun-stack-detect-");
    expect(await detectWorkspaceStack(root)).toBe("generic");
  });
});
