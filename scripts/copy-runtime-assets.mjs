// The runtime build's files that tsc does not emit, copied without a shell so the
// build also runs from Windows cmd and PowerShell.
import { cpSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const runtime = path.join(path.dirname(fileURLToPath(import.meta.url)), "../packages/runtime");

cpSync(
  path.join(runtime, "src/workspace/hash-anchors.dict"),
  path.join(runtime, "dist/workspace/hash-anchors.dict")
);
const skill = path.join(runtime, "dist/app-help/mokun-help");
rmSync(skill, { recursive: true, force: true });
cpSync(path.join(runtime, "src/app-help/mokun-help"), skill, { recursive: true });
