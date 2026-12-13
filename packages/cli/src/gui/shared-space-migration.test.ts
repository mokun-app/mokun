// The shared space's connectors and skills move to the app once, losing nothing.
import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { deriveSkillIdentity, mcpServerLaunchDigest, trustProjectMcpServer } from "@mokun/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";

import { migrateSharedSpace } from "./shared-space-migration.js";

type Entry = { name: string; transport: "stdio"; command: string; args?: string[] };
const server = (name: string, command = "node"): Entry => ({
  name,
  transport: "stdio",
  command,
  args: ["serve.js"]
});

function boot() {
  const base = makeTempDirSync("mokun-shared-migration-");
  vi.stubEnv("HOME", path.join(base, "home"));
  const configDir = path.join(base, "config");
  const root = path.join(configDir, "Chat Workspace");
  fs.mkdirSync(path.join(root, ".mokun"), { recursive: true });
  return { host: { configDir, workspaceRoot: root, isChatMode: true }, configDir, root, base };
}

const write = (file: string, servers: Entry[]): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ schemaVersion: "1.0.0", servers }));
};
const read = (file: string): Entry[] => JSON.parse(fs.readFileSync(file, "utf8")).servers;
const trust = (configDir: string, root: string, entry: Entry): void =>
  trustProjectMcpServer(configDir, root, entry as never);

afterEach(() => vi.unstubAllEnvs());

describe("migrateSharedSpace connectors", () => {
  it("moves trusted servers to the app config, leaves untrusted ones, and runs once", () => {
    const { host, configDir, root } = boot();
    const trusted = server("notes");
    const pending = server("unknown");
    write(path.join(root, ".mokun", "mcp.json"), [trusted, pending]);
    trust(configDir, root, trusted);

    migrateSharedSpace(host);

    expect(read(path.join(configDir, "mcp.json")).map((s) => s.name)).toEqual(["notes"]);
    expect(read(path.join(root, ".mokun", "mcp.json")).map((s) => s.name)).toEqual(["unknown"]);

    write(path.join(root, ".mokun", "mcp.json"), [trusted]);
    migrateSharedSpace(host);
    expect(read(path.join(root, ".mokun", "mcp.json")).map((s) => s.name)).toEqual(["notes"]);
  });

  it("keeps a clashing name under a suffix, and drops an identical duplicate", () => {
    const { host, configDir, root } = boot();
    write(path.join(configDir, "mcp.json"), [server("notes", "python"), server("same")]);
    const clash = server("notes", "node");
    const twin = server("same");
    write(path.join(root, ".mokun", "mcp.json"), [clash, twin]);
    trust(configDir, root, clash);
    trust(configDir, root, twin);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    migrateSharedSpace(host);

    const names = read(path.join(configDir, "mcp.json")).map((s) => s.name);
    expect(names).toEqual(["notes", "same", "notes-shared"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("notes-shared"));
    expect(read(path.join(root, ".mokun", "mcp.json"))).toEqual([]);
    warn.mockRestore();
  });

  it("moves a drop-in fragment's trusted server and removes the emptied fragment", () => {
    const { host, configDir, root } = boot();
    const entry = server("search");
    const fragment = path.join(root, ".mokun", "mcp.d", "search.json");
    write(fragment, [entry]);
    trust(configDir, root, entry);
    expect(mcpServerLaunchDigest(entry as never, root)).toBeTruthy();

    migrateSharedSpace(host);

    expect(read(path.join(configDir, "mcp.json")).map((s) => s.name)).toEqual(["search"]);
    expect(fs.existsSync(fragment)).toBe(false);
  });

  it("does nothing outside the chat runtime", () => {
    const { host, configDir, root } = boot();
    const entry = server("notes");
    write(path.join(root, ".mokun", "mcp.json"), [entry]);
    trust(configDir, root, entry);
    migrateSharedSpace({ ...host, isChatMode: false });
    expect(fs.existsSync(path.join(configDir, "mcp.json"))).toBe(false);
  });
});

describe("migrateSharedSpace skills", () => {
  it("moves skill folders to the app's dirs and keeps the app's copy on a clash", () => {
    const { host, root, base } = boot();
    const home = path.join(base, "home", ".config", "mokun");
    const skill = (dir: string, id: string, body: string): void => {
      fs.mkdirSync(path.join(dir, id), { recursive: true });
      fs.writeFileSync(path.join(dir, id, "SKILL.md"), body);
    };
    skill(path.join(root, ".mokun", "skills"), "notes", "shared");
    skill(path.join(root, ".mokun", "skills-chat"), "chatty", "chat");
    skill(path.join(home, "skills"), "notes", "app");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    migrateSharedSpace(host);

    const text = (p: string): string => fs.readFileSync(p, "utf8");
    expect(text(path.join(home, "skills", "notes", "SKILL.md"))).toBe("app");
    expect(text(path.join(home, "skills", "notes-shared", "SKILL.md"))).toBe("shared");
    expect(text(path.join(home, "skills-chat", "chatty", "SKILL.md"))).toBe("chat");
    expect(fs.readdirSync(path.join(root, ".mokun", "skills"))).toEqual([]);
    warn.mockRestore();
  });
});

describe("migrateSharedSpace skill ids", () => {
  const idOf = (dir: string, frontmatterId?: string): string =>
    deriveSkillIdentity({ frontmatterId, frontmatterName: undefined, skillDir: dir }).id;

  it("keeps a skill's id when its folder moves, so pins and slash commands stay valid", () => {
    const { host, root, base } = boot();
    const from = path.join(root, ".mokun", "skills", "notes");
    fs.mkdirSync(from, { recursive: true });
    fs.writeFileSync(path.join(from, "SKILL.md"), "---\nname: Notes\n---\nbody");
    const before = idOf(from);

    migrateSharedSpace(host);

    const to = path.join(base, "home", ".config", "mokun", "skills", "notes");
    expect(fs.existsSync(to)).toBe(true);
    expect(idOf(to)).toBe(before);
  });

  it("gives a clash-renamed copy its folder's id and leaves the original's id alone", () => {
    const { host, root, base } = boot();
    const home = path.join(base, "home", ".config", "mokun", "skills");
    for (const dir of [path.join(home, "notes"), path.join(root, ".mokun", "skills", "notes")]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "SKILL.md"), "---\nname: Notes\n---\nbody");
    }
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    migrateSharedSpace(host);

    expect(idOf(path.join(home, "notes-shared"))).toBe("notes-shared");
    expect(idOf(path.join(home, "notes-shared"), "notes")).toBe("notes");
    warn.mockRestore();
  });
});
