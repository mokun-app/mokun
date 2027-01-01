import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  describeProjectHooks,
  ProjectHookRunner,
  switchProjectHook,
  trustHookSource
} from "./project-hooks.js";

const stopHooks = (...commands: string[]) => ({
  enabled: true,
  hooks: { Stop: [{ hooks: commands.map((command) => ({ type: "command", command })) }] }
});

/** A project with two hooks of its own, one of the user's and one the organization manages. */
async function project() {
  const root = await makeTempDir("mokun-hook-sources-ws-");
  const configDir = await makeTempDir("mokun-hook-sources-cfg-");
  const overrides = { homeDir: root, managedPath: path.join(configDir, "managed.json") };
  await mkdir(path.join(root, ".mokun"));
  const file = path.join(root, ".mokun", "hooks.json");
  const write = (target: string, value: unknown) => writeFile(target, JSON.stringify(value));
  await write(file, stopHooks("printf seeds", "printf tools"));
  await write(path.join(configDir, "hooks.json"), stopHooks("printf mine"));
  await write(overrides.managedPath, stopHooks("printf company"));
  const shown = () => describeProjectHooks(configDir, root, overrides);
  const own = () => shown().sources.find(({ id }) => id === "project")!;
  const allow = (hash: string) =>
    trustHookSource(configDir, root, { sourceId: "project", hash }, overrides);
  const turn = (on: boolean, hookId?: string) =>
    switchProjectHook(configDir, root, { on, ...(hookId ? { hookId } : {}) }, overrides);
  const runner = new ProjectHookRunner(root, { configDir, ...overrides });
  const said = async () => {
    runner.reload();
    return (await runner.run("Stop", {})).additionalContext?.split("\n") ?? [];
  };
  return {
    root,
    shown,
    own,
    allow,
    turn,
    runner,
    said,
    edit: (value: unknown) => write(file, value)
  };
}

describe("the hooks page", () => {
  it("allows the project's own hooks only as they were shown", async () => {
    const { own, allow, said, edit } = await project();
    const { hash, state } = own();
    expect(state).toBe("untrusted");
    expect(await said()).toEqual(["company", "mine"]);

    await edit(stopHooks("printf other"));
    expect(() => allow(hash!)).toThrow(/changed/);
    allow(own().hash!);
    expect(own()).toMatchObject({
      state: "trusted",
      hooks: [{ command: "printf other", on: true }]
    });
    expect(own().hash).toBeUndefined();
    expect(await said()).toEqual(["company", "mine", "other"]);
  });

  it("shows an imported hook's matcher as its file spells it", async () => {
    const { shown, root } = await project();
    await mkdir(path.join(root, ".claude"));
    const group = { matcher: "Edit|Write", hooks: [{ type: "command", command: "printf edit" }] };
    await writeFile(
      path.join(root, ".claude", "settings.json"),
      JSON.stringify({ hooks: { PostToolUse: [group] } })
    );
    const hooks = shown().sources.flatMap((source) => source.hooks);
    expect(hooks.find(({ command }) => command === "printf edit")?.matcher).toBe("Edit|Write");
  });

  it("switches one hook off and on without touching its file or its approval", async () => {
    const { own, allow, turn, said } = await project();
    allow(own().hash!);
    const [seeds] = own().hooks;
    turn(false, seeds!.id);
    expect(own()).toMatchObject({ state: "trusted", hooks: [{ on: false }, { on: true }] });
    expect(await said()).toEqual(["company", "mine", "tools"]);
    turn(true, seeds!.id);
    expect(await said()).toEqual(["company", "mine", "seeds", "tools"]);
  });

  it("the main switch stops all but the managed hooks and keeps the single switches", async () => {
    const { shown, own, allow, turn, runner, said } = await project();
    turn(false);
    runner.reload();
    expect(runner.takeOffNotice()).toBeUndefined();
    allow(own().hash!);
    turn(false, own().hooks[1]!.id);
    expect(shown().enabled).toBe(false);
    expect(await said()).toEqual(["company"]);
    turn(true);
    expect(await said()).toEqual(["company", "mine", "seeds"]);
  });

  it("an edited command starts switched on and waits for the user", async () => {
    const { own, allow, turn, edit } = await project();
    allow(own().hash!);
    turn(false, own().hooks[0]!.id);
    await edit(stopHooks("printf seeds --all", "printf tools"));
    expect(own()).toMatchObject({ state: "changed", hooks: [{ on: true }, { on: true }] });
  });
});
