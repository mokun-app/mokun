import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { workspaceConsistencyCheck } from "./workspace-consistency-check.js";

interface Report {
  findings: Array<{ message: string }>;
}

async function check(files: Record<string, string>): Promise<Report> {
  const root = makeTempDirSync("mokun-consistency-");
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text);
  return JSON.parse(await workspaceConsistencyCheck(root, { paths: Object.keys(files) })) as Report;
}

describe("named import against the target's exports", () => {
  it("does not read `export` inside a declared name as an export keyword", async () => {
    const report = await check({
      "a.ts": "function exportData(): number { return 1; }\nconst exportsMap = {};\n",
      "b.ts":
        'import { exportData, exportsMap } from "./a";\nconsole.log(exportData, exportsMap);\n'
    });
    const messages = report.findings.map((finding) => finding.message);
    expect(messages).toContain("Named import `exportData` is not exported by a.ts.");
    expect(messages).toContain("Named import `exportsMap` is not exported by a.ts.");
  });

  it("accepts a name that is really exported", async () => {
    const report = await check({
      "a.ts": "export function exportData(): number { return 1; }\nexport const answer = 1;\n",
      "b.ts": 'import { exportData, answer } from "./a";\nconsole.log(exportData, answer);\n'
    });
    expect(report.findings.filter((f) => f.message.startsWith("Named import"))).toEqual([]);
  });
});
