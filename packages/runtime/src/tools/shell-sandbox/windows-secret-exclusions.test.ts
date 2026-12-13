import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  isRecordedExclusion,
  lastingSecretExclusions,
  refreshProfileGrant,
  withoutRecorded,
  type ProfileExclusionModules
} from "./windows-secret-exclusions.js";

const HOME = "C:\\Users\\ada";
const SECRETS = [
  "C:\\Users\\ada\\.ssh",
  "C:\\Users\\ada\\AppData\\Local\\Google\\Chrome\\User Data",
  "C:\\Users\\ada\\.android\\adbkey",
  "C:\\Users\\ada\\.bash_history",
  "D:\\vault\\token.txt"
];
const ROOTS = ["C:\\Users\\ada\\.android", "C:\\Users\\ada\\.npm"];
const SRT_WIN = { exe: "srt-win.exe", prependArgs: ["--srt-win"] };

function fakeProfile(state: string, recorded: string[]) {
  const extra = [...recorded];
  const modules = {
    getWindowsProfileReadStatusAsync: vi.fn(async () => ({ state, extraExclusions: [...extra] })),
    grantWindowsProfileRead: vi.fn(async (options: { exclude?: readonly string[] }) => {
      extra.push(...(options.exclude ?? []));
      return {};
    })
  } as unknown as ProfileExclusionModules;
  return { modules, extra };
}

describe("lastingSecretExclusions", () => {
  it("records stores inside the profile, never one inside a toolchain write root or outside the profile", () => {
    expect(lastingSecretExclusions(HOME, SECRETS, ROOTS)).toEqual([
      ".ssh",
      "AppData\\Local\\Google\\Chrome\\User Data",
      ".bash_history"
    ]);
  });

  it("matches recorded entries by containment, whatever the case", () => {
    expect(isRecordedExclusion(".SSH\\config", [".ssh"])).toBe(true);
    expect(isRecordedExclusion(".sshd", [".ssh"])).toBe(false);
  });
});

describe("refreshProfileGrant", () => {
  it("records the missing stores once and returns the absolute paths the session may drop", async () => {
    const { modules } = fakeProfile("current", [".ssh"]);
    const recorded = await refreshProfileGrant(modules, SRT_WIN, SECRETS, ROOTS, HOME);
    expect(modules.grantWindowsProfileRead).toHaveBeenCalledWith({
      srtWin: SRT_WIN,
      exclude: ["AppData\\Local\\Google\\Chrome\\User Data", ".bash_history"]
    });
    expect([...recorded].sort()).toEqual(
      [
        "C:\\Users\\ada\\.ssh",
        "C:\\Users\\ada\\AppData\\Local\\Google\\Chrome\\User Data",
        "C:\\Users\\ada\\.bash_history"
      ].sort()
    );

    const again = await refreshProfileGrant(modules, SRT_WIN, SECRETS, ROOTS, HOME);
    expect(modules.grantWindowsProfileRead).toHaveBeenLastCalledWith({ srtWin: SRT_WIN });
    expect(again.size).toBe(3);
  });

  it("walks a current grant on every start, so folders created and files replaced since become readable", async () => {
    const { modules } = fakeProfile("current", [".ssh"]);
    await refreshProfileGrant(modules, SRT_WIN, [], ROOTS, HOME);
    await refreshProfileGrant(modules, SRT_WIN, [], ROOTS, HOME);
    expect(modules.grantWindowsProfileRead).toHaveBeenCalledTimes(2);
    expect(modules.grantWindowsProfileRead).toHaveBeenCalledWith({ srtWin: SRT_WIN });
  });

  it("keeps what the grant already records when another session blocks the walk", async () => {
    const busy = fakeProfile("current", [".ssh", "AppData\\Local\\Google\\Chrome\\User Data"]);
    vi.mocked(busy.modules.grantWindowsProfileRead).mockRejectedValueOnce(
      new Error("profile_grant_blocked_by_session")
    );
    const recorded = await refreshProfileGrant(busy.modules, SRT_WIN, SECRETS, ROOTS, HOME);
    expect([...recorded].sort()).toEqual(
      ["C:\\Users\\ada\\.ssh", "C:\\Users\\ada\\AppData\\Local\\Google\\Chrome\\User Data"].sort()
    );
  });

  it("keeps every secret a session deny without a current grant or when the grant fails", async () => {
    const absent = fakeProfile("absent", []);
    expect((await refreshProfileGrant(absent.modules, SRT_WIN, SECRETS, ROOTS, HOME)).size).toBe(0);
    expect(absent.modules.grantWindowsProfileRead).not.toHaveBeenCalled();

    const busy = fakeProfile("current", []);
    vi.mocked(busy.modules.grantWindowsProfileRead).mockRejectedValueOnce(
      new Error("profile_grant_blocked_by_session")
    );
    expect((await refreshProfileGrant(busy.modules, SRT_WIN, SECRETS, ROOTS, HOME)).size).toBe(0);
  });
});

describe("withoutRecorded", () => {
  it("drops recorded denies and files of a recorded state dir, keeps its directories", () => {
    const state = makeTempDirSync("mokun-state-");
    const fresh = path.join(state, "created-later.json");
    const sessions = path.join(state, "sessions");
    writeFileSync(fresh, "{}");
    mkdirSync(sessions);
    const secret = "C:\\Users\\ada\\.ssh";
    const denies = { denyRead: [secret, fresh, sessions], denyWrite: [fresh, sessions] };
    expect(
      withoutRecorded(denies, { recorded: new Set([secret]), ungrantedFilesIn: [state] })
    ).toEqual({
      denyRead: [sessions],
      denyWrite: [sessions]
    });
    expect(withoutRecorded(denies, { recorded: new Set(), ungrantedFilesIn: [] })).toEqual(denies);
  });
});
