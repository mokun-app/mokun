import { mkdir, writeFile, access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { remediateOutOfSliceShellEffects } from "./shell-slice-remediation.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("shell-slice-remediation", () => {
  it("steers out-of-slice shell touches without deleting files", async () => {
    const root = await makeTempDir("mokun-shell-remediate-");
    await mkdir(path.join(root, "js"), { recursive: true });
    await writeFile(path.join(root, "js/engine.js"), "export {}", "utf8");
    await writeFile(path.join(root, "js/main.js"), "ok", "utf8");

    const result = await remediateOutOfSliceShellEffects({
      workspaceRoot: root,
      slicePlanState: {
        activeIndex: 0,
        slices: [
          {
            id: "runnable-core",
            title: "Runnable core",
            allowedPatterns: ["index.html", "js/main.js"],
            acceptanceChecks: []
          }
        ]
      },
      effects: { touched: ["js/engine.js", "js/main.js"], deleted: [] }
    });

    expect(result.violations.map((v) => v.path)).toEqual(["js/engine.js"]);
    expect(result.control).toMatchObject({ kind: "advisory", family: "optimization_nudge" });
    expect(result.control?.summary).toContain("`js/engine.js`");
    expect(result.control?.summary).not.toContain("`js/main.js`");
    expect(result.control?.evidenceScope).toBe("index.html, js/main.js");
    await expect(access(path.join(root, "js/engine.js"), constants.F_OK)).resolves.toBeUndefined();
    await expect(access(path.join(root, "js/main.js"), constants.F_OK)).resolves.toBeUndefined();
  });
});
