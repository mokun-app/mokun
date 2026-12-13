import { describe, expect, it } from "vitest";

import { findUserTool } from "./user-tool-env.js";

/** A file system that ignores case, as NTFS does: PATHEXT spells `.EXE`, the file `.exe`. */
function present(...files: string[]): (candidate: string) => boolean {
  const set = new Set(files.map((file) => file.toLowerCase()));
  return (candidate) => set.has(candidate.toLowerCase());
}

/** What a Windows lookup found; the case of the PATHEXT entry that matched is the file system's business. */
function foundOnWindows(
  name: string,
  env: NodeJS.ProcessEnv,
  isFile: (candidate: string) => boolean
): string | undefined {
  return findUserTool(name, env, { platform: "win32", isFile })?.toLowerCase();
}

describe("findUserTool", () => {
  it("finds node.exe for `node` on a Windows machine whose variable is spelled Path", () => {
    const env = { Path: "C:\\Windows\\System32;C:\\tools\\node", PATHEXT: ".COM;.EXE;.BAT;.CMD" };
    // Node's Windows zip also carries an extensionless `npm` shell script, which Windows cannot run.
    const isFile = present(
      "C:\\tools\\node\\node.exe",
      "C:\\tools\\node\\npm",
      "C:\\tools\\node\\npm.cmd"
    );
    expect(foundOnWindows("node", env, isFile)).toBe("c:\\tools\\node\\node.exe");
    expect(foundOnWindows("npm", env, isFile)).toBe("c:\\tools\\node\\npm.cmd");
  });

  it("falls back to the stock extensions when PATHEXT is missing, and keeps a named extension", () => {
    const env = { PATH: "C:\\tools\\node" };
    const isFile = present("C:\\tools\\node\\node.exe");
    expect(foundOnWindows("node", env, isFile)).toBe("c:\\tools\\node\\node.exe");
    expect(foundOnWindows("node.exe", env, isFile)).toBe("c:\\tools\\node\\node.exe");
  });

  it("does not find a tool that is on no PATH entry", () => {
    const env = { Path: "C:\\Windows\\System32" };
    expect(foundOnWindows("node", env, present())).toBeUndefined();
  });

  it("keeps the POSIX rules: exact name, colon separator, upper-case PATH only", () => {
    const isFile = (candidate: string) =>
      candidate === "/opt/node/bin/node" || candidate === "/opt/node/bin/node.exe";
    const posix = { platform: "linux" as const, isFile };
    expect(findUserTool("node", { PATH: "/usr/bin:/opt/node/bin" }, posix)).toBe(
      "/opt/node/bin/node"
    );
    expect(findUserTool("node", { Path: "/opt/node/bin" }, posix)).toBeNull();
    expect(findUserTool("node.exe", { PATH: "/opt/node/bin" }, posix)).toBe(
      "/opt/node/bin/node.exe"
    );
  });
});
