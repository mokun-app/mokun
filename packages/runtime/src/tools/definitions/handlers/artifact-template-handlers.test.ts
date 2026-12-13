import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { handleGetArtifactCraft } from "./artifact-template-handlers.js";

const craft = (root: string): string =>
  (JSON.parse(handleGetArtifactCraft({ family: "document" }, root)) as { craft: string }).craft;

describe("get_artifact_craft follows the tools the session offers", () => {
  it("teaches the Office renderers on the default surface", () => {
    expect(craft(makeTempDirSync("mokun-craft-"))).toContain("create_document");
  });

  it("keeps a Design project's output type surface", () => {
    const root = makeTempDirSync("mokun-craft-");
    writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({ design: { outputType: "website" } })
    );
    expect(craft(root)).not.toContain("create_document");
  });
});
