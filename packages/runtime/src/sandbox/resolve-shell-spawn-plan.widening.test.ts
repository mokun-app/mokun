import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { createSessionShellGrants } from "../permissions/session-shell-grants.js";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import { ensureRegistryProxy } from "./registry-proxy.js";
import { releaseProxyIdentity } from "./registry-proxy-grants.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";
import type { SandboxWideningScope } from "./types.js";

const onMac = process.platform === "darwin";
const tokens: string[] = [];

afterEach(() => {
  for (const token of tokens.splice(0)) releaseProxyIdentity(token);
});

function project(): string {
  const root = canonicalizeSandboxPath(makeTempDirSync("mokun-widen-"));
  fs.writeFileSync(path.join(root, ".env"), "SECRET_KEY=demo\n");
  fs.writeFileSync(path.join(root, ".env.local"), "OTHER=demo\n");
  return root;
}

function plan(root: string, widening?: SandboxWideningScope, escalate = false) {
  return resolveShellSpawnPlan({
    command: "venv/bin/python manage.py migrate",
    workspaceRoot: root,
    env: { PATH: process.env.PATH ?? "" },
    wrapCommand: (command) => command,
    transport: "pipe",
    config: { mode: "prefer", fullNetwork: false },
    ...(widening ? { widening } : {}),
    ...(escalate ? { escalate: true } : {})
  });
}

describe.skipIf(!onMac)("a spawn under the chat's sandbox widening (Seatbelt)", () => {
  it("opens only the granted credential file and not the network", async () => {
    await ensureRegistryProxy();
    const root = project();
    const grants = createSessionShellGrants();
    tokens.push(grants.hostToken());
    grants.noteDenied({ credentialFiles: [path.join(root, ".env")], hosts: [] }, "x");
    grants.remember(
      `project-sandbox:${JSON.stringify({ widen: { credentialFiles: [path.join(root, ".env")], hosts: [] } })}`
    );
    const spawn = plan(root, { store: grants, roots: [root] });
    const profile = spawn.argv[2] ?? "";
    expect(spawn.sandboxed).toBe(true);
    expect(profile).toContain(`(allow file-read-data (literal "${path.join(root, ".env")}"))`);
    expect(profile).not.toContain(`(literal "${path.join(root, ".env.local")}")`);
    expect(profile).not.toMatch(/\(allow network-outbound\)(?!\s*\()/);
  });

  it("really reads the granted file and still not the other credential file", () => {
    const root = project();
    const grants = createSessionShellGrants();
    const env = path.join(root, ".env");
    grants.noteDenied({ credentialFiles: [env], hosts: [] }, "x");
    grants.remember(
      `project-sandbox:${JSON.stringify({ widen: { credentialFiles: [env], hosts: [] } })}`
    );
    const spawn = resolveShellSpawnPlan({
      command: "cat .env; cat .env.local",
      workspaceRoot: root,
      env: { PATH: process.env.PATH ?? "" },
      wrapCommand: (command) => command,
      transport: "pipe",
      config: { mode: "prefer", fullNetwork: false },
      widening: { store: grants, roots: [root] }
    });
    const run = spawnSync(spawn.argv[0]!, spawn.argv.slice(1), { cwd: root, encoding: "utf8" });
    expect(run.stdout).toContain("SECRET_KEY=demo");
    expect(run.stdout).not.toContain("OTHER=demo");
    expect(run.stderr).toContain(".env.local");
  });

  it("identifies the chat at the proxy, and Mokun's own programs by another identity", async () => {
    await ensureRegistryProxy();
    const root = project();
    const chatA = createSessionShellGrants();
    tokens.push(chatA.hostToken());
    const withToken = plan(root, { store: chatA, roots: [root] });
    expect(withToken.env.HTTPS_PROXY).toContain(`mokun:${chatA.hostToken()}@127.0.0.1`);
    const own = plan(root).env.HTTPS_PROXY;
    expect(own).toMatch(/^http:\/\/mokun:[0-9a-f]+@127\.0\.0\.1:\d+$/);
    expect(own).not.toContain(chatA.hostToken());
  });

  it("leaves a full escalate outside the sandbox, whatever the chat widened", () => {
    const root = project();
    const spawn = plan(root, { store: createSessionShellGrants(), roots: [root] }, true);
    expect(spawn.sandboxed).toBe(false);
    expect(spawn.passthroughReason).toBe("user-approved escalate");
  });
});

describe.skipIf(!onMac)("a spawn in a linked worktree (Seatbelt)", () => {
  function linkedWorktree(): { linked: string; common: string } {
    const base = canonicalizeSandboxPath(makeTempDirSync("mokun-plan-wt-"));
    const main = path.join(base, "main");
    fs.mkdirSync(main);
    const git = (...args: string[]) => spawnSync("git", args, { cwd: main, encoding: "utf8" });
    git("init", "-q");
    git(
      "-c",
      "user.name=Dev",
      "-c",
      "user.email=dev@example.test",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "one"
    );
    git("worktree", "add", "-q", "../linked");
    return { linked: path.join(base, "linked"), common: path.join(main, ".git") };
  }
  const profileOf = (root: string, filesystem?: "read-only") =>
    resolveShellSpawnPlan({
      command: "git commit -m x",
      workspaceRoot: root,
      env: { PATH: process.env.PATH ?? "" },
      wrapCommand: (command) => command,
      transport: "pipe",
      config: { mode: "prefer", fullNetwork: false, ...(filesystem ? { filesystem } : {}) }
    }).argv[2] ?? "";

  it("opens the repository's git dir for writing and keeps its hooks and config closed", () => {
    const { linked, common } = linkedWorktree();
    const profile = profileOf(linked);
    const allow = profile.indexOf(`(allow file-write* (subpath "${common}"))`);
    expect(allow).toBeGreaterThan(-1);
    // Last match wins: the denials of the control entries come after the allow.
    for (const denied of [
      `(deny file-write* (subpath "${path.join(common, "hooks")}"))`,
      `(deny file-write* (literal "${path.join(common, "config")}"))`
    ]) {
      expect(profile.indexOf(denied), denied).toBeGreaterThan(allow);
    }
  });

  it("opens nothing for the main worktree or a read-only project tree", () => {
    const { linked, common } = linkedWorktree();
    const allow = `(allow file-write* (subpath "${common}"))`;
    expect(profileOf(path.dirname(common))).not.toContain(allow);
    expect(profileOf(linked, "read-only")).not.toContain(allow);
  });
});
