import { readFile } from "node:fs/promises";
import path from "node:path";

import { runToolArgsReplay, validateIncidentFixture } from "@mokun/runtime";

export async function runReplayCommand(args: string[]): Promise<number> {
  const fileArg = args.find((arg) => !arg.startsWith("--"));
  if (!fileArg)
    throw new Error("Usage: mokun replay <incident-fixture.json> [--validate] [--json]");
  const filePath = path.resolve(process.cwd(), fileArg);
  const fixture = JSON.parse(await readFile(filePath, "utf8")) as unknown;
  validateIncidentFixture(fixture);
  if (args.includes("--validate")) {
    if (args.includes("--json")) console.log(JSON.stringify({ valid: true, filePath }));
    else console.log(`valid replay fixture: ${filePath}`);
    return 0;
  }
  const report = await runToolArgsReplay(fixture);
  if (args.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`${report.matched ? "PASS" : "FAIL"}: ${report.fixtureId ?? filePath}`);
    for (const call of report.calls)
      console.log(`- ${call.toolName} (${call.callId}): ${call.status}`);
  }
  return report.matched ? 0 : 1;
}
