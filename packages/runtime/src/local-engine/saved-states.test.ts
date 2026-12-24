import { existsSync, readdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { SavedStates, stateOwner, type StateOwner } from "./saved-states.js";

const FINCH: StateOwner = { modelFile: "/models/finch.gguf", made: "engine 1" };
const HERON: StateOwner = { modelFile: "/models/heron.gguf", made: "engine 1" };

function saved(freeBytes = 1_000_000) {
  const dir = path.join(makeTempDirSync("mokun-ss-"), "states");
  const states = new SavedStates(dir, () => Promise.resolve(freeBytes));
  let clock = 1_000;
  const write = (name: string, bytes: number) => {
    states.prepare();
    writeFileSync(path.join(dir, name), Buffer.alloc(bytes), { mode: 0o644 });
    clock += 1;
    utimesSync(path.join(dir, name), clock, clock);
    return name;
  };
  return { dir, states, write };
}

describe("SavedStates", () => {
  it("names a state by its text, its model and how it was made", () => {
    const { states } = saved();
    const name = states.head([1, 2], FINCH);
    expect(states.head([1, 2], FINCH)).toBe(name);
    const others = [
      states.head([12], FINCH),
      states.head([1, 2], HERON),
      states.head([1, 2], { ...FINCH, made: "engine 2" }),
      states.chat("1 2", FINCH)
    ];
    expect(new Set([name, ...others]).size).toBe(5);
    expect(states.chat("../../walk", FINCH)).toMatch(/^chat-[0-9a-f-]+\.bin$/);
  });

  it("keeps what was used last within a fifth of the free disk", async () => {
    const { dir, states, write } = saved(7_000);
    const [old, older, fresh] = [1, 2, 3].map((n) => states.head([n], FINCH)) as [
      string,
      string,
      string
    ];
    write(old, 1_000);
    write(older, 1_000);
    write(fresh, 1_000);
    states.used(old);
    await states.settle(fresh);
    // (7000 free + 3000 of its own) / 5 = 2000.
    expect([old, older, fresh].map((name) => states.has(name))).toEqual([true, false, true]);
    expect(states.bytes()).toBe(2_000);
    if (process.platform !== "win32") {
      expect(statSync(path.join(dir, fresh)).mode & 0o777).toBe(0o600);
      expect(statSync(dir).mode & 0o777).toBe(0o700);
    }
  });

  it("lets a long conversation go before the beginning every new chat needs", async () => {
    const { states, write } = saved(7_000);
    const stale = write(states.head([1], FINCH), 600);
    const head = write(states.head([2], FINCH), 800);
    const chat = write(states.chat("s1", FINCH), 600);
    const tooLong = write(states.chat("s2", FINCH), 1_500);
    await states.settle(tooLong);
    // (7000 free + 3500 of its own) / 5 = 2100.
    expect([stale, head, chat, tooLong].map((name) => states.has(name))).toEqual([
      true,
      true,
      true,
      false
    ]);
  });

  it("writes nothing the disk or the share has no room for", async () => {
    const { states } = saved(10_000);
    expect(await states.hasRoomFor(2_000, 9_000)).toBe(true);
    expect(await states.hasRoomFor(2_001, 9_000)).toBe(false);
    expect(await states.hasRoomFor(0, 10_001)).toBe(false);
  });

  it("replaces the state of the same text once the engine or an option changed", async () => {
    const { states, write } = saved();
    const before = write(states.chat("s1", FINCH), 10);
    const other = write(states.chat("s2", FINCH), 10);
    const after = write(states.chat("s1", { ...FINCH, made: "engine 2" }), 10);
    await states.settle(after);
    expect([before, other, after].map((name) => states.has(name))).toEqual([false, true, true]);
  });

  it("deletes with the chat, with the model, or everything of its own", () => {
    const { dir, states, write } = saved();
    const names = [
      write(states.chat("s1", FINCH), 10),
      write(states.chat("s1", HERON), 10),
      write(states.chat("s2", FINCH), 10),
      write(states.head([1], HERON), 10)
    ];
    write("notes.txt", 10);
    states.forgetChat("s1");
    expect(names.map((name) => states.has(name))).toEqual([false, false, true, true]);
    states.forgetModel(HERON.modelFile);
    expect(names.map((name) => states.has(name))).toEqual([false, false, true, false]);
    states.clear();
    expect(readdirSync(dir)).toEqual(["notes.txt"]);
  });

  it("makes no folder by being asked", () => {
    const { dir, states } = saved();
    expect(states.bytes()).toBe(0);
    states.clear();
    expect(existsSync(dir)).toBe(false);
  });

  it("takes a replaced model file for another one", async () => {
    const file = path.join(makeTempDirSync("mokun-ss-"), "finch.gguf");
    writeFileSync(file, "one");
    const before = await stateOwner(file, [file], ["--swa-full"]);
    expect(await stateOwner(file, [file], ["--swa-full"])).toEqual(before);
    expect((await stateOwner(file, [file], [])).made).not.toBe(before.made);
    writeFileSync(file, "another");
    expect((await stateOwner(file, [file], ["--swa-full"])).made).not.toBe(before.made);
  });
});
