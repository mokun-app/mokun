import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import {
  workspaceEnvironmentCheck,
  type EnvironmentCheckDeps,
  type EnvironmentCheckResult
} from "./workspace-environment-check.js";

async function run(root: string, deps: EnvironmentCheckDeps = {}): Promise<EnvironmentCheckResult> {
  return JSON.parse(await workspaceEnvironmentCheck(root, deps)) as EnvironmentCheckResult;
}

async function writePkg(root: string, pkg: Record<string, unknown>): Promise<void> {
  await writeFile(path.join(root, "package.json"), JSON.stringify(pkg), "utf8");
}

const rules = (result: EnvironmentCheckResult): string[] => result.findings.map((f) => f.rule);

describe("workspaceEnvironmentCheck: node engines", () => {
  it("passes an empty workspace", async () => {
    const result = await run("/nonexistent-root-for-env-check");
    expect(result.success).toBe(true);
    expect(result.findings).toHaveLength(0);
  });

  it("flags a mismatch against the shell's Node, not the bundled runtime", async () => {
    const root = await makeTempDir("mokun-env-node-");
    await writePkg(root, { engines: { node: ">=18" } });
    const result = await run(root, { toolchainVersion: async () => "v16.20.0" });
    expect(result.success).toBe(false);
    expect(result.findings).toContainEqual(
      expect.objectContaining({ rule: "toolchain-version-mismatch", severity: "error" })
    );
  });

  it("passes when the shell's Node satisfies a disjunction", async () => {
    const root = await makeTempDir("mokun-env-node-or-");
    await writePkg(root, { engines: { node: ">=18 <19 || >=20" } });
    expect(rules(await run(root, { toolchainVersion: async () => "v18.19.0" }))).toEqual([]);
    expect(rules(await run(root, { toolchainVersion: async () => "v22.1.0" }))).toEqual([]);
    expect(rules(await run(root, { toolchainVersion: async () => "v19.9.0" }))).toEqual([
      "toolchain-version-mismatch"
    ]);
  });

  it("downgrades to a warning when the shell's Node cannot be determined", async () => {
    const root = await makeTempDir("mokun-env-node-unknown-");
    await writePkg(root, { engines: { node: ">=99" } });
    const result = await run(root, { toolchainVersion: async () => null });
    expect(result.success).toBe(true);
    expect(result.findings).toEqual([
      expect.objectContaining({ rule: "toolchain-version-undetermined", severity: "warning" })
    ]);
  });

  it("stays silent for an engines range it cannot read", async () => {
    const root = await makeTempDir("mokun-env-node-tag-");
    await writePkg(root, { engines: { node: "lts/*" } });
    expect(rules(await run(root, { toolchainVersion: async () => "v20.0.0" }))).toEqual([]);
  });

  it("probes the real shell node by default", async () => {
    const root = await makeTempDir("mokun-env-node-real-");
    await writePkg(root, { engines: { node: ">=0.1.0" } });
    const result = await run(root);
    expect(result.findings.filter((f) => f.rule === "toolchain-version-mismatch")).toHaveLength(0);
  }, 30_000);
});

describe("workspaceEnvironmentCheck: env files", () => {
  it("warns when .env.example exists but no env file does", async () => {
    const root = await makeTempDir("mokun-env-dotenv-");
    await writeFile(path.join(root, ".env.example"), "API_KEY=\n", "utf8");
    const result = await run(root);
    expect(result.success).toBe(true);
    expect(result.findings).toContainEqual(
      expect.objectContaining({ rule: "missing-env-file", severity: "warning" })
    );
  });

  it.each([".env", ".env.local", ".env.development", ".env.production.local"])(
    "does not warn when %s is present alongside the example",
    async (name) => {
      const root = await makeTempDir("mokun-env-dotenv-ok-");
      await writeFile(path.join(root, ".env.example"), "API_KEY=\n", "utf8");
      await writeFile(path.join(root, name), "API_KEY=secret\n", "utf8");
      expect(rules(await run(root))).not.toContain("missing-env-file");
    }
  );

  it("does not count a second example file as a real env file", async () => {
    const root = await makeTempDir("mokun-env-dotenv-two-examples-");
    await writeFile(path.join(root, ".env.example"), "A=\n", "utf8");
    await writeFile(path.join(root, ".env.sample"), "A=\n", "utf8");
    expect(rules(await run(root))).toContain("missing-env-file");
  });
});

describe("workspaceEnvironmentCheck: docker", () => {
  async function dockerWorkspace(): Promise<{ root: string; home: string }> {
    const root = await makeTempDir("mokun-env-docker-");
    await writeFile(path.join(root, "Dockerfile"), "FROM scratch\n", "utf8");
    return { root, home: await makeTempDir("mokun-env-docker-home-") };
  }

  async function touch(file: string): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, "", "utf8");
  }

  it("does not warn when no Dockerfile or compose file exists", async () => {
    const root = await makeTempDir("mokun-env-nodocker-");
    expect(rules(await run(root))).not.toContain("docker-socket-unavailable");
  });

  it.each([
    [".orbstack/run/docker.sock"],
    [".colima/default/docker.sock"],
    [".colima/work/docker.sock"],
    [".rd/docker.sock"],
    [".docker/desktop/docker.sock"]
  ])("accepts the %s socket", async (relative) => {
    const { root, home } = await dockerWorkspace();
    await touch(path.join(home, relative));
    const result = await run(root, { env: {}, homedir: home, platform: "linux" });
    expect(rules(result)).not.toContain("docker-socket-unavailable");
  });

  it("honours a DOCKER_HOST unix socket and trusts remote transports", async () => {
    const { root, home } = await dockerWorkspace();
    const custom = path.join(home, "custom", "d.sock");
    await touch(custom);
    expect(
      rules(await run(root, { env: { DOCKER_HOST: `unix://${custom}` }, homedir: home }))
    ).not.toContain("docker-socket-unavailable");
    expect(
      rules(await run(root, { env: { DOCKER_HOST: "tcp://10.0.0.5:2375" }, homedir: home }))
    ).not.toContain("docker-socket-unavailable");
    expect(
      rules(
        await run(root, {
          env: { DOCKER_HOST: `unix://${path.join(home, "missing.sock")}` },
          homedir: home
        })
      )
    ).toContain("docker-socket-unavailable");
  });

  it("accepts the XDG_RUNTIME_DIR rootless socket", async () => {
    const { root, home } = await dockerWorkspace();
    const runtimeDir = path.join(home, "run-user");
    await touch(path.join(runtimeDir, "docker.sock"));
    const result = await run(root, { env: { XDG_RUNTIME_DIR: runtimeDir }, homedir: home });
    expect(rules(result)).not.toContain("docker-socket-unavailable");
  });
});
