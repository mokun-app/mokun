import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  isInsideWorkingFolder,
  normalizeWorkingFolderPath,
  validateWorkingFolderGrant
} from "./chat-working-folder-policy.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("validateWorkingFolderGrant", () => {
  it("rejects the filesystem root and home", () => {
    expect(validateWorkingFolderGrant("/").ok).toBe(false);
    expect(validateWorkingFolderGrant(os.homedir()).ok).toBe(false);
  });

  it("rejects the folders that hold every user's home", () => {
    if (process.platform === "win32") return;
    expect(validateWorkingFolderGrant("/Users").ok).toBe(false);
    expect(validateWorkingFolderGrant("/home").ok).toBe(false);
    expect(validateWorkingFolderGrant("/home/").ok).toBe(false);
  });

  it("rejects a symlink that lands on home or a system folder", () => {
    if (process.platform === "win32") return;
    const dir = makeTempDirSync("mokun-cowork-grant-link-");
    const fakeHome = path.join(dir, "example-home");
    fs.mkdirSync(fakeHome);
    const homeLink = path.join(dir, "shortcut-home");
    const systemLink = path.join(dir, "shortcut-usr");
    fs.symlinkSync(fakeHome, homeLink);
    fs.symlinkSync("/usr", systemLink);
    const homedir = vi.spyOn(os, "homedir").mockReturnValue(fakeHome);
    try {
      expect(validateWorkingFolderGrant(homeLink).ok).toBe(false);
      expect(validateWorkingFolderGrant(systemLink).ok).toBe(false);
      fs.mkdirSync(path.join(fakeHome, "project"));
      expect(validateWorkingFolderGrant(path.join(fakeHome, "project")).ok).toBe(true);
    } finally {
      homedir.mockRestore();
    }
  });

  it("rejects system directories", () => {
    if (process.platform === "win32") return;
    expect(validateWorkingFolderGrant("/usr").ok).toBe(false);
    expect(validateWorkingFolderGrant("/System").ok).toBe(false);
    expect(validateWorkingFolderGrant("/Applications").ok).toBe(false);
  });

  it("rejects the boot, kernel and runtime trees and package-manager prefixes", () => {
    if (process.platform === "win32") return;
    for (const folder of [
      "/boot",
      "/sys",
      "/sys/kernel",
      "/run",
      "/lib",
      "/lib64",
      "/opt/homebrew"
    ]) {
      expect(validateWorkingFolderGrant(folder).ok, folder).toBe(false);
    }
    // /opt itself is not a system tree: application and project folders live there.
    const opt = makeTempDirSync("mokun-cowork-opt-");
    expect(validateWorkingFolderGrant(opt).ok).toBe(true);
  });

  it("rejects any user's home folder, not only the current user's, but not folders inside", () => {
    if (process.platform === "win32") return;
    for (const folder of ["/root", "/home/alice", "/Users/alice", "/home/Alice/"]) {
      const verdict = validateWorkingFolderGrant(folder);
      expect(verdict.ok, folder).toBe(false);
      if (!verdict.ok) expect(verdict.error).toMatch(/Home is too broad/);
    }
    // A folder inside a home, or macOS's shared folder, is an ordinary grant: the
    // verdict is then about existence, not about the home rule.
    for (const folder of ["/home/alice/project", "/Users/Shared"]) {
      const verdict = validateWorkingFolderGrant(folder);
      if (!verdict.ok) expect(verdict.error).not.toMatch(/Home is too broad/);
    }
  });

  it("accepts an existing dedicated folder", () => {
    const dir = makeTempDirSync("mokun-cowork-grant-");
    try {
      const grant = validateWorkingFolderGrant(dir);
      expect(grant.ok).toBe(true);
      if (grant.ok) expect(grant.path).toBe(path.resolve(dir));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a missing path", () => {
    const missing = path.join(makeTempDirSync("mokun-cowork-"), "missing");
    const grant = validateWorkingFolderGrant(missing);
    expect(grant.ok).toBe(false);
  });
});

describe("working folder helpers", () => {
  it("detects paths inside the granted folder", () => {
    const root = "/Users/dev/Inbox";
    expect(isInsideWorkingFolder("/Users/dev/Inbox", root)).toBe(true);
    expect(isInsideWorkingFolder("/Users/dev/Inbox/notes.md", root)).toBe(true);
    expect(isInsideWorkingFolder("/Users/dev/Inbox2/notes.md", root)).toBe(false);
  });
});

describe("a folder the native picker canonicalized on Windows", () => {
  it("is the same folder as its plain spelling, so the system-folder check and containment see it", () => {
    for (const plain of ["C:\\Users\\alice\\site", "C:\\Windows"]) {
      const verbatim = `\\\\?\\${plain}`;
      expect(normalizeWorkingFolderPath(verbatim)).toBe(normalizeWorkingFolderPath(plain));
    }
  });
});
