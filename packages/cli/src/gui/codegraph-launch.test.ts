import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildCodegraphEnv,
  isCodegraphServer,
  resolveCodegraphLauncher,
  type CodegraphLaunchProbe
} from "./codegraph-launch.js";
import type { EnabledMcpServer } from "./mcp-runtime.js";

const shimIn = (root: string) =>
  path.join(root, "node_modules", "@colbymchenry", "codegraph", "npm-shim.js");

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
  it("runs the runtime's own npm shim with the bundled node on Linux", () => {
    const runtime = path.join("/usr/lib/Mokun", "runtime");
    const launcher = resolveCodegraphLauncher(probe({}, [shimIn(runtime)]));
    expect(launcher).toEqual({
      command: path.join(runtime, "node"),
      prefixArgs: [shimIn(runtime)]
    });
  });

  it("uses node.exe and the resolved package on Windows", () => {
    const pkgDir = path.join(
      "C:",
      "Mokun",
      "runtime",
      "node_modules",
      "@colbymchenry",
      "codegraph"
    );
    const exe = path.join("C:", "Mokun", "runtime", "node.exe");
    const launcher = resolveCodegraphLauncher(
      probe(
        {
          platform: "win32",
          execPath: exe,
          resourcesDir: "C:/Mokun",
          resolvePackageDir: () => pkgDir
        },
        [path.join(pkgDir, "npm-shim.js")]
      )
    );
    expect(launcher.command).toBe(exe);
    expect(launcher.prefixArgs).toEqual([path.join(pkgDir, "npm-shim.js")]);
  });

  it("takes the Resources node when the host process is not node (Mac app, Tauri sidecar)", () => {
    const res = "/Applications/Mokun.app/Contents/Resources";
    const resNode = path.join(res, "node");
    const shim = shimIn(path.join(res, "runtime"));
    const launcher = resolveCodegraphLauncher(
      probe(
        {
          platform: "darwin",
          execPath: "/Applications/Mokun.app/Contents/MacOS/Mokun",
          resourcesDir: res
        },
        [resNode, shim]
      )
    );
    expect(launcher).toEqual({ command: resNode, prefixArgs: [shim] });
  });

  it("falls back to a codegraph binary when no shim is installed", () => {
    expect(resolveCodegraphLauncher(probe({}))).toEqual({ command: "codegraph", prefixArgs: [] });
    const legacy = path.join("/usr/lib/Mokun", "codegraph");
    expect(resolveCodegraphLauncher(probe({}, [legacy]))).toEqual({
      command: legacy,
      prefixArgs: []
    });
    expect(resolveCodegraphLauncher(probe({}, ["/opt/homebrew/bin/codegraph"])).command).toBe(
      "/opt/homebrew/bin/codegraph"
    );
  });
});

describe("codegraph server detection and env", () => {
  const stdio = (command: string, args: string[]): EnabledMcpServer =>
    ({ name: "other", kind: "stdio", command, args }) as unknown as EnabledMcpServer;

  it("recognises the node + shim launch and a plain codegraph binary", () => {
    expect(isCodegraphServer(stdio("/x/node", [shimIn("/x"), "serve"]))).toBe(true);
    expect(isCodegraphServer(stdio("/x/codegraph.exe", []))).toBe(true);
    expect(isCodegraphServer(stdio("/x/node", ["/x/server.js"]))).toBe(false);
  });

  it("never lets the shim download a bundle", () => {
    expect(buildCodegraphEnv().CODEGRAPH_NO_DOWNLOAD).toBe("1");
  });
});
