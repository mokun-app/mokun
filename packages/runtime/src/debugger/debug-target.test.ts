import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  debugAdapterFor,
  leavesSandbox,
  resolveDebugTarget,
  type DebugTargetProbe
} from "./debug-target.js";

const root = makeTempDirSync("debug-target-");
const at = (name: string): string => path.join(root, name);
for (const name of ["plan.py", "main.go", "beds"]) writeFileSync(at(name), "");
mkdirSync(at("cmd"));

function probe(found: Record<string, string>, executables: string[] = []): DebugTargetProbe {
  return {
    findTool: (name) => found[name] ?? null,
    findAppleTool: () => null,
    isExecutable: (file) => executables.includes(file)
  };
}

const request = (fields: Record<string, unknown>) => ({
  args: ["--rows", "4"],
  test: false,
  cwd: root,
  workspaceRoot: root,
  ...fields
});

describe("which debugger a program needs", () => {
  it("goes by the file, a module being Python and a folder being Go", () => {
    const adapterOf = (fields: { program?: string; module?: string }) =>
      debugAdapterFor({ test: false, ...fields });
    expect(adapterOf({ module: "pytest" })).toBe("debugpy");
    expect(adapterOf({ program: at("plan.py") })).toBe("debugpy");
    expect(adapterOf({ program: at("main.go") })).toBe("delve");
    expect(adapterOf({ program: at("cmd") })).toBe("delve");
    expect(adapterOf({ program: at("beds") })).toBe("lldb");
    expect(adapterOf({ program: at("missing") })).toBeUndefined();
    expect(adapterOf({})).toBeUndefined();
  });

  it("keeps only Python inside the sandbox", () => {
    expect(["debugpy", "delve", "lldb"].filter((id) => leavesSandbox(id as "lldb"))).toEqual([
      "delve",
      "lldb"
    ]);
  });
});

describe("how a program is started", () => {
  it.skipIf(process.platform === "win32")("prefers the project's own Python", () => {
    const own = at(".venv/bin/python");
    const target = resolveDebugTarget(
      request({ program: at("plan.py") }),
      probe({ python3: "/usr/local/bin/python3" }, [own])
    );
    expect(target).toMatchObject({
      command: own,
      launch: { program: at("plan.py"), args: ["--rows", "4"], python: [own] }
    });
  });

  it("debugs the package of a Go test file, and builds outside the project", () => {
    const target = resolveDebugTarget(
      request({ program: at("main.go"), test: true }),
      probe({ dlv: "/opt/tools/dlv" })
    );
    if ("error" in target) throw new Error(target.error);
    expect(target.launch).toMatchObject({ mode: "test", program: root });
    expect(String(target.launch.output).startsWith(root)).toBe(false);
  });

  it("says what is missing and how to get it", () => {
    const error = (fields: Record<string, unknown>, found = probe({})): string => {
      const target = resolveDebugTarget(request(fields), found);
      return "error" in target ? target.error : "";
    };
    expect(error({ program: at("gone.py") })).toContain("does not exist");
    expect(error({ program: at("plan.py") })).toContain("no Python");
    expect(error({ program: at("main.go") })).toContain("go install");
    expect(error({ program: at("beds") })).toContain("not an executable");
    expect(error({ program: at("beds") }, probe({}, [at("beds")]))).toContain("lldb-dap");
    expect(error({})).toContain("name a program");
  });
});
