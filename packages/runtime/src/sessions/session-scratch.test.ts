import { existsSync, lstatSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { endRuntimeState, endSessionState } from "../utils/session-end.js";
import {
  keepSessionScratch,
  openSessionScratch,
  removeSessionScratch,
  sessionScratchRel
} from "./session-scratch.js";

const SESSION = "3f2a9c1e-77aa-4b1e-9d00-123456789abc";

describe("session scratch folder", () => {
  it("is the session's short id below .mokun/tmp", () => {
    expect(sessionScratchRel(SESSION)).toBe(".mokun/tmp/3f2a9c1e");
  });

  it("removes only this session's folder, leaving other chats' folders", () => {
    const root = makeTempDirSync("mokun-scratch-");
    const own = path.join(root, sessionScratchRel(SESSION));
    const other = path.join(root, ".mokun/tmp/b8d4e2f0");
    for (const dir of [own, other]) {
      mkdirSync(path.join(dir, "nested"), { recursive: true });
      writeFileSync(path.join(dir, "nested", "probe.json"), "{}");
    }
    removeSessionScratch(root, SESSION);
    expect(existsSync(own)).toBe(false);
    expect(existsSync(path.join(other, "nested", "probe.json"))).toBe(true);
    removeSessionScratch(root, SESSION);
  });

  it("never follows a symlink placed where the folder should be", () => {
    const root = makeTempDirSync("mokun-scratch-");
    const outside = makeTempDirSync("mokun-scratch-outside-");
    writeFileSync(path.join(outside, "keep.txt"), "user file");
    mkdirSync(path.join(root, ".mokun/tmp"), { recursive: true });
    symlinkSync(outside, path.join(root, sessionScratchRel(SESSION)));
    removeSessionScratch(root, SESSION);
    expect(existsSync(path.join(outside, "keep.txt"))).toBe(true);
  });

  it("creates the folder before the model is told it is there", () => {
    const root = makeTempDirSync("mokun-scratch-");
    openSessionScratch(root, SESSION);
    expect(lstatSync(path.join(root, sessionScratchRel(SESSION))).isDirectory()).toBe(true);
    openSessionScratch(root, SESSION);
  });

  it("creates nothing through a symlinked .mokun/tmp", () => {
    const root = makeTempDirSync("mokun-scratch-");
    const outside = makeTempDirSync("mokun-scratch-outside-");
    mkdirSync(path.join(root, ".mokun"), { recursive: true });
    symlinkSync(outside, path.join(root, ".mokun/tmp"));
    openSessionScratch(root, SESSION);
    expect(readdirSync(outside)).toEqual([]);
  });

  it("keeps the folder of a chat that only left memory until the chat or the process ends", () => {
    const root = makeTempDirSync("mokun-scratch-");
    const sessions = ["aaaaaaaa-deleted", "bbbbbbbb-at-exit", "cccccccc-open-elsewhere"];
    const folders = sessions.map((id) => path.join(root, sessionScratchRel(id)));
    sessions.forEach((id, at) => {
      openSessionScratch(root, id);
      keepSessionScratch(root, id, () => at === 2);
    });
    const left = () => folders.map((folder) => existsSync(folder));
    expect(left()).toEqual([true, true, true]);
    endSessionState(sessions[0]!);
    expect(left()).toEqual([false, true, true]);
    endRuntimeState();
    expect(left()).toEqual([false, false, true]);
  });
});
