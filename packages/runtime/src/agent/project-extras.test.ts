import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { ProjectHookRunner, switchProjectHook, trustHookSource } from "./hooks/project-hooks.js";
import { describeProjectExtras } from "./project-extras.js";

const claudeStop = (...commands: string[]) => ({
  hooks: { Stop: [{ hooks: commands.map((command) => ({ type: "command", command })) }] }
});

/** A project with two hooks, an agent, a command and two rules, beside a home with its own. */
async function gardenProject() {
  const root = await makeTempDir("mokun-extras-ws-");
  const home = await makeTempDir("mokun-extras-home-");
  const configDir = await makeTempDir("mokun-extras-cfg-");
  const write = async (file: string, text: string) => {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  const settings = (deny: string[]) => ({
    ...claudeStop("printf water", "printf weed"),
    permissions: { deny, allow: ["Bash(ls)"] }
  });
  const agent = (name: string) => `---\nname: ${name}\ndescription: Plans beds\n---\nPlan.\n`;
  const shared = path.join(root, ".claude");
  await write(
    path.join(shared, "settings.json"),
    JSON.stringify(settings(["Read(./keys/**)", "Bash(rm:*)"]))
  );
  await write(path.join(shared, "agents", "planner.md"), agent("planner"));
  await write(path.join(shared, "commands", "sow.md"), "Sow the next bed.\n");
  const own = path.join(home, ".claude");
  await write(path.join(own, "settings.json"), JSON.stringify(claudeStop("printf mine")));
  await write(path.join(own, "agents", "mine.md"), agent("mine"));
  await write(path.join(own, "commands", "mine.md"), "My own.\n");
  const overrides = { homeDir: home, managedPath: path.join(configDir, "managed.json") };
  return {
    shown: () => describeProjectExtras({ configDir, workspaceRoot: root, skills: 1 }, overrides),
    allow: (source: { sourceId: string; hash: string; hookIds?: string[] }) =>
      trustHookSource(configDir, root, source, overrides),
    switchOff: (hookId?: string) =>
      switchProjectHook(configDir, root, { on: false, ...(hookId ? { hookId } : {}) }, overrides),
    edit: (...commands: string[]) =>
      write(path.join(shared, "settings.json"), JSON.stringify(claudeStop(...commands))),
    said: async () =>
      (await new ProjectHookRunner(root, { configDir, ...overrides }).run("Stop", {}))
        .additionalContext
  };
}

describe("what an opened project brings along", () => {
  it("names the project's own things, not the user's", async () => {
    const { shown } = await gardenProject();
    const { hooks, found } = shown();
    expect(hooks.map(({ hooks: list }) => list.map(({ command }) => command))).toEqual([
      ["printf water", "printf weed"]
    ]);
    expect(found).toEqual({ agents: 1, commands: 1, skills: 1, denyRules: 2 });
  });

  it("runs only the ticked hooks of an allowed source", async () => {
    const { shown, allow, said, edit } = await gardenProject();
    const source = shown().hooks[0]!;
    const hookIds = [source.hooks[1]!.id];
    expect(() => allow({ sourceId: source.id, hash: "other", hookIds })).toThrow(/changed/);
    expect(shown().hooks[0]!.hooks).toHaveLength(2);

    allow({ sourceId: source.id, hash: source.hash!, hookIds });
    expect(await said()).toBe("weed");
    expect(shown().hooks).toEqual([]);

    // An edited hook is a new question; the one that was left out stays decided.
    await edit("printf water", "printf harvest");
    expect(shown().hooks[0]!.hooks.map(({ command }) => command)).toEqual(["printf harvest"]);
  });

  it("does not ask about hooks the user switched off", async () => {
    const { shown, switchOff } = await gardenProject();
    const [first, second] = shown().hooks[0]!.hooks;
    switchOff(first!.id);
    expect(shown().hooks[0]!.hooks).toEqual([second]);
    switchOff();
    expect(shown().hooks).toEqual([]);
  });
});
