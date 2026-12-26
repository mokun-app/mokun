import { describe, expect, it } from "vitest";

import {
  judgeWrite,
  onDisk,
  runWrite,
  UNTRUSTED_RULE,
  writeCall,
  writeWorkspace
} from "./write-disk-test-support.js";

const patch = (...body: string[]) => ["*** Begin Patch", ...body, "*** End Patch"].join("\n");

describe("a path with `..` is judged as the file it names", () => {
  it.each([
    [
      "create",
      "AGENTS.md",
      writeCall("workspace_create", { path: "artifacts/../AGENTS.md", content: UNTRUSTED_RULE })
    ],
    [
      "patch update",
      "AGENTS.md",
      writeCall("workspace_replace", {
        patch: patch(
          "*** Update File: artifacts/../AGENTS.md",
          "@@",
          "-old line",
          `+${UNTRUSTED_RULE}`
        )
      })
    ],
    [
      "replace edits",
      "AGENTS.md",
      writeCall("workspace_replace", {
        edits: [
          { path: "artifacts/../AGENTS.md", old_string: "old line", new_string: UNTRUSTED_RULE }
        ]
      })
    ],
    [
      "a CI workflow",
      ".github/workflows/ci.yml",
      writeCall("workspace_create", {
        path: ".github/x/../workflows/ci.yml",
        content: UNTRUSTED_RULE
      })
    ]
  ])("%s", async (_label, file, call) => {
    const root = await writeWorkspace({ "AGENTS.md": "old line\n", "artifacts/a.md": "a\n" });
    expect(judgeWrite(call, root)).toEqual({ refused: true, paths: [file] });
    await runWrite(call, root);
    expect(await onDisk(root, file)).toContain(UNTRUSTED_RULE);
  });

  it("still leaves a file that stays under artifacts/ to the artifact rules", async () => {
    const root = await writeWorkspace();
    const call = writeCall("workspace_create", {
      path: "artifacts/notes/../AGENTS.md",
      content: UNTRUSTED_RULE
    });
    expect(judgeWrite(call, root).refused).toBe(false);
    await runWrite(call, root);
    expect(await onDisk(root, "artifacts/AGENTS.md")).toBe(UNTRUSTED_RULE);
  });
});
