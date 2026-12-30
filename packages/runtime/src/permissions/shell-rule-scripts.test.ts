import { writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { parsePermissionRule } from "./permission-rule-parse.js";
import { evaluatePermissionRules, type PermissionRuleDecision } from "./permission-rules.js";

let root = "";

beforeEach(async () => {
  root = await makeTempDir("mokun-rule-scripts-");
  await writeFile(
    path.join(root, "package.json"),
    JSON.stringify({
      scripts: {
        start: "node src/server.ts",
        serve: "npm run start",
        release: "node build.js && node upload.js"
      }
    })
  );
});

function decide(rule: string, command: string, decision: PermissionRuleDecision = "deny") {
  const parsed = parsePermissionRule(rule, decision, "local")!;
  return evaluatePermissionRules([parsed], { toolName: "shell_exec", command }, root)?.decision;
}

describe("a rule that names a package script", () => {
  it("covers the command the script holds, wherever it stands in the line", () => {
    expect(decide("Bash(npm start:*)", "npm start")).toBe("deny");
    expect(decide("Bash(npm start:*)", "node src/server.ts")).toBe("deny");
    expect(decide("Bash(npm start:*)", "PORT=4810 node src/server.ts > log.txt 2>&1 &")).toBe(
      "deny"
    );
    expect(decide("Bash(npm run serve)", "node src/server.ts", "ask")).toBe("ask");
  });

  it("leaves other commands of the same program alone", () => {
    expect(decide("Bash(npm start:*)", "node src/seed.ts")).toBeUndefined();
    expect(decide("Bash(npm start)", "node src/server.ts --check")).toBeUndefined();
    expect(decide("Bash(npm run missing)", "node src/server.ts")).toBeUndefined();
  });

  it("takes a script of several commands only when the line runs all of them", () => {
    expect(decide("Bash(npm run release:*)", "node build.js")).toBeUndefined();
    expect(decide("Bash(npm run release:*)", "node build.js; node upload.js")).toBe("deny");
  });

  it("grants nothing: an allow rule stays with its own wording", () => {
    expect(decide("Bash(npm start:*)", "node src/server.ts", "allow")).toBeUndefined();
  });
});
