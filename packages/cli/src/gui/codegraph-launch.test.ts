import path from "node:path";

import { getLoginShellEnv } from "@mokun/runtime";
import { describe, expect, it } from "vitest";

import {
  buildCodegraphEnv,
  resolveCodegraphLauncher,
  type CodegraphLaunchProbe
} from "./codegraph-launch.js";
import { isCodegraphServer } from "@mokun/runtime";
import type { EnabledMcpServer } from "@mokun/runtime";

const entryIn = (pkgDir: string) => path.join(pkgDir, "dist", "bin", "codegraph.js");

function probe(over: Partial<CodegraphLaunchProbe>, files: string[] = []): CodegraphLaunchProbe {
  return {
    platform: "linux",
    execPath: "/usr/lib/Mokun/runtime/node",
    resourcesDir: "/usr/lib/Mokun",
    existsSync: (file) => files.includes(file),
    resolvePackageDir: () => null,
    ...over
  };
}

describe("resolveCodegraphLauncher", () => {
  it("runs the package entry with the host node and the baseline WASM flag", () => {
    const pkgDir = "/usr/lib/Mokun/runtime/node_modules/@mokun/codegraph";
    const launcher = resolveCodegraphLauncher(probe({ resolvePackageDir: () => pkgDir }));
    expect(launcher).toEqual({
      command: "/usr/lib/Mokun/runtime/node",
      prefixArgs: ["--liftoff-only", entryIn(pkgDir)]
    });
  });

  it("starts node.exe directly on Windows", () => {
    const pkgDir = path.join("C:", "Mokun", "runtime", "node_modules", "@mokun", "codegraph");
    const exe = path.join("C:", "Mokun", "runtime", "node.exe");
    const launcher = resolveCodegraphLauncher(
      probe({ platform: "win32", execPath: exe, resolvePackageDir: () => pkgDir })
    );
    expect(launcher.command).toBe(exe);
    expect(launcher.prefixArgs).toEqual(["--liftoff-only", entryIn(pkgDir)]);
  });

  it("takes the Resources node when the host process is not node (Mac app, Tauri sidecar)", () => {
    const res = "/Applications/Mokun.app/Contents/Resources";
    const resNode = path.join(res, "node");
    const launcher = resolveCodegraphLauncher(
      probe(
        {
          platform: "darwin",
          execPath: "/Applications/Mokun.app/Contents/MacOS/Mokun",
          resourcesDir: res
        },
        [resNode]
      )
    );
    expect(launcher.command).toBe(resNode);
    expect(launcher.prefixArgs[1]).toBe(
      entryIn(path.join(res, "runtime", "node_modules", "@mokun", "codegraph"))
    );
  });
});

describe("codegraph server detection and env", () => {
  const stdio = (command: string, args: string[]): EnabledMcpServer =>
    ({ name: "other", kind: "stdio", command, args }) as unknown as EnabledMcpServer;

  it("recognises the current launch and the ones earlier versions saved", () => {
    const entry = "/x/node_modules/@mokun/codegraph/dist/bin/codegraph.js";
    expect(isCodegraphServer(stdio("/x/node", ["--liftoff-only", entry, "serve"]))).toBe(true);
    const shim = "/x/node_modules/@colbymchenry/codegraph/npm-shim.js";
    expect(isCodegraphServer(stdio("/x/node", [shim, "serve"]))).toBe(true);
    expect(isCodegraphServer(stdio("/x/codegraph.exe", []))).toBe(true);
    expect(isCodegraphServer(stdio("/x/node", ["/x/server.js"]))).toBe(false);
  });

  it("recognises the auto-attached server by its id", () => {
    const attached = { name: "codegraph-workspace", kind: "stdio" } as unknown as EnabledMcpServer;
    expect(isCodegraphServer(attached)).toBe(true);
  });

  it("adds nothing to the login environment", () => {
    expect(buildCodegraphEnv()).toEqual({ ...getLoginShellEnv() });
  });
});
