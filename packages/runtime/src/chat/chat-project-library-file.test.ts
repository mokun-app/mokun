import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { createChatProject } from "../projects/chat-project-admin.js";
import { addChatProjectLibraryFile } from "./chat-project-library-file.js";

describe("addChatProjectLibraryFile", () => {
  it("adds into the named project only and refuses an unknown one", () => {
    const configDir = fs.realpathSync(makeTempDirSync("pwf-library-config-"));
    const alpha = createChatProject(configDir, { name: "Alpha" });
    const beta = createChatProject(configDir, { name: "Beta" });
    const source = path.join(makeTempDirSync("pwf-library-src-"), "brief.md");
    fs.writeFileSync(source, "hello");

    const result = addChatProjectLibraryFile(configDir, alpha.id, source);

    expect(result).toMatchObject({ success: true, ref: "library/brief" });
    expect(fs.existsSync(path.join(alpha.workspaceRoot, "library", "brief", "brief.md"))).toBe(
      true
    );
    expect(fs.existsSync(path.join(beta.workspaceRoot, "library"))).toBe(false);
    expect(addChatProjectLibraryFile(configDir, "missing", source)).toEqual({
      success: false,
      error: "project not found"
    });
  });
});
