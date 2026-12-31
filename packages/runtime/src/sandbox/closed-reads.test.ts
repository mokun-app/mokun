import { spawnSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { createSessionShellGrants } from "../permissions/session-shell-grants.js";
import { closedReadNamedBy, closedReadRules } from "./closed-reads.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";

const onMac = process.platform === "darwin";
const reads = (closed: string[], reopened: string[] = []) => ({ closed, reopened });

/** `outer/vendor` beside `outer/project`, each with one file. */
function folders() {
  const outer = realpathSync(makeTempDirSync("closed-reads-"));
  const project = path.join(outer, "project");
  const vendor = path.join(outer, "vendor");
  mkdirSync(path.join(vendor, "lib"), { recursive: true });
  mkdirSync(project);
  writeFileSync(path.join(vendor, "secret.txt"), "vendor text\n");
  writeFileSync(path.join(vendor, "lib", "open.txt"), "open text\n");
  writeFileSync(path.join(project, "own.txt"), "own text\n");
  return { outer, project, vendor };
}

describe("closedReadNamedBy", () => {
  const closed = reads(["/opt/vendor/pkg"], ["/opt/vendor/pkg/docs"]);
  const names = (command: string, open: string[] = ["/work/app"]) =>
    closedReadNamedBy(command, closed, open);

  it("finds the folder however the line reaches it", () => {
    expect(names("cat /opt/vendor/pkg/index.js")).toBe("/opt/vendor/pkg");
    expect(names("cd /opt/vendor && grep -r foo pkg/lib")).toBe("/opt/vendor/pkg");
    expect(names('ls "/opt/vendor/pkg" | head')).toBe("/opt/vendor/pkg");
  });

  it("leaves other paths, reopened ones and attached folders alone", () => {
    expect(names("ls /opt/vendor/other && npm test")).toBeUndefined();
    expect(names("cat /opt/vendor/pkg/docs/readme.md")).toBeUndefined();
    expect(names("cat /opt/vendor/pkg/index.js", ["/opt/vendor"])).toBeUndefined();
  });

  it("does not take the project for a refused folder around it", () => {
    const around = reads(["/work"]);
    expect(closedReadNamedBy("cd /work/app && ls", around, ["/work/app"])).toBeUndefined();
    expect(closedReadNamedBy("ls /work/other", around, ["/work/app"])).toBe("/work");
  });
});

describe("closedReadRules", () => {
  const rules = (closed: string[], extra: object = {}) =>
    closedReadRules({
      workspaceRoot: "/work/app",
      fullNetwork: false,
      closedReads: reads(closed),
      ...extra
    });

  it("opens the project inside a refused folder again", () => {
    expect(rules(["/work"])).toEqual({ closed: ["/work"], open: ["/work/app"] });
  });

  it("closes nothing a command cannot start without", () => {
    expect(rules([os.homedir(), "/", "/usr/lib"]).closed).toEqual([]);
    expect(rules(["/opt/tools"], { pathEnv: "/opt/tools/bin:/bin" }).closed).toEqual([]);
  });

  it("drops a refusal the user answered by attaching the folder", () => {
    expect(rules(["/data/set"], { extraWritablePaths: ["/data"] }).closed).toEqual([]);
  });
});

describe.skipIf(!onMac)("a command after a refused outside read (Seatbelt)", () => {
  const { outer, project, vendor } = folders();
  const run = (command: string, grants: ReturnType<typeof createSessionShellGrants>) => {
    const plan = resolveShellSpawnPlan({
      command,
      workspaceRoot: project,
      env: { PATH: "/usr/bin:/bin", HOME: os.homedir() },
      wrapCommand: (line) => line,
      transport: "pipe",
      config: { mode: "prefer", fullNetwork: false },
      widening: { store: grants, roots: [project] }
    });
    const [program, ...args] = plan.argv;
    const ran = spawnSync(program!, args, { cwd: project, env: plan.env, encoding: "utf8" });
    return { sandboxed: plan.sandboxed, ...ran };
  };

  it("cannot read the folder, still works in the project, and reads what was allowed again", () => {
    const grants = createSessionShellGrants();
    // The path is assembled, so no text check could see it.
    const read = `d=${outer}/ven; cat "\${d}dor/secret.txt"`;
    expect(run(read, grants).stdout).toBe("vendor text\n");

    grants.refusedReads.refuse([vendor]);
    const refused = run(read, grants);
    expect(refused.sandboxed).toBe(true);
    expect(refused.stdout).toBe("");
    expect(refused.status).not.toBe(0);
    expect(run("cat own.txt", grants).stdout).toBe("own text\n");

    grants.refusedReads.allow([path.join(vendor, "lib")]);
    expect(run(`cat ${vendor}/lib/open.txt`, grants).stdout).toBe("open text\n");
    expect(run(read, grants).stdout).toBe("");

    grants.refusedReads.allow([vendor]);
    expect(run(read, grants).stdout).toBe("vendor text\n");
  });

  it("holds for a refused folder around the project and for one approved run", () => {
    const grants = createSessionShellGrants();
    grants.refusedReads.refuse([outer]);
    expect(run("cat own.txt; pwd -P", grants).stdout).toBe(`own text\n${project}\n`);
    expect(run(`cat ${vendor}/secret.txt`, grants).stdout).toBe("");
    const once = grants.forOneRun({ credentialFiles: [], hosts: [] });
    expect(once.closedReads?.().closed).toEqual([outer]);
  });

  it("survives the chat's scope", () => {
    const grants = createSessionShellGrants();
    grants.refusedReads.refuse([vendor]);
    const next = createSessionShellGrants({ restore: grants.snapshot() });
    expect(next.closedReads?.().closed).toEqual([vendor]);
  });
});
