import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { consentBearingTarget } from "../../agent/policy/path-boundary-consent.js";
import { isHarnessOwnedPath } from "../../workspace/harness-owned-paths.js";
import {
  canonicalizeFsPath,
  foldWin32Aliases,
  isSamePath,
  protectedWriteTargetReason
} from "../../utils/path-identity.js";

/** Win32 name aliases the OS folds onto the protected object. */
const SETTINGS_ALIASES = [
  ".claude/settings.json",
  ".claude/settings.json.",
  ".claude/settings.json ",
  ".claude/settings.json. . ",
  ".claude/settings.json::$DATA",
  ".claude/settings.json:stream",
  ".claude/settings.json:stream:$DATA",
  ".claude./settings.json",
  ".claude /settings.json"
];
const STORE_ALIASES = [
  ".mokun/checkpoints/x",
  ".mokun./checkpoints/x",
  ".mokun /checkpoints/x",
  ".mokun/checkpoints./x",
  ".mokun/checkpoints/x::$DATA",
  ".mokun::$INDEX_ALLOCATION/checkpoints/x"
];

describe("win32 spelling aliases", () => {
  beforeEach(() => {
    vi.spyOn(process, "platform", "get").mockReturnValue("win32");
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("folds trailing dots/spaces and stream suffixes per segment", () => {
    const fold = (value: string) => foldWin32Aliases(value).split(path.sep).join("/");
    expect(fold("/ws/a. /b.txt::$DATA")).toBe("/ws/a/b.txt");
    expect(fold("/ws/x.sh:stream")).toBe("/ws/x.sh");
    expect(fold("/ws/.../keep")).toBe("/ws/keep");
  });

  it("folds a very long run of dots and spaces", () => {
    const run = ". ".repeat(50_000);
    expect(
      foldWin32Aliases(path.join(path.parse(process.cwd()).root, `a${run}x`)).endsWith(`a${run}x`)
    ).toBe(true);
    expect(foldWin32Aliases(path.join(path.parse(process.cwd()).root, `a${run}`))).toBe(
      path.join(path.parse(process.cwd()).root, "a")
    );
  });

  it.each(SETTINGS_ALIASES)("consentBearingTarget catches %s", (spelling) => {
    const root = makeTempDirSync("mokun-win32-ws-");
    expect(consentBearingTarget(spelling, root)).toBe(".claude/settings.json");
    expect(consentBearingTarget(path.join(root, spelling), root)).toBe(".claude/settings.json");
  });

  it.each(STORE_ALIASES)("protects the checkpoint store through %s", (spelling) => {
    const root = makeTempDirSync("mokun-win32-ws-");
    expect(isHarnessOwnedPath(spelling)).toBe(true);
    expect(protectedWriteTargetReason(path.join(root, spelling), [root])).not.toBeNull();
  });

  it("treats an alias as the same object as its plain spelling", () => {
    const root = makeTempDirSync("mokun-win32-ws-");
    expect(isSamePath(path.join(root, "a.txt::$DATA"), path.join(root, "a.txt"))).toBe(true);
    expect(canonicalizeFsPath(path.join(root, "a.txt. ")).path).toBe(
      canonicalizeFsPath(path.join(root, "a.txt")).path
    );
  });
});

describe("posix hosts keep these names distinct", () => {
  it("does not fold a trailing dot off a directory name", () => {
    const root = makeTempDirSync("mokun-posix-ws-");
    expect(isSamePath(path.join(root, "a."), path.join(root, "a"))).toBe(false);
  });
});
