import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { McpAutoOnboardingService } from "./auto-onboarding-service.js";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";

describe("McpAutoOnboardingService", () => {
  it("builds effective config and writes atomically", async () => {
    const tempDir = await makeTempDir("mokun-mcp-auto-");
    const mokunDir = path.join(tempDir, ".mokun");
    const dropInDir = path.join(mokunDir, "mcp.d");
    await mkdir(dropInDir, { recursive: true });

    const globalPath = path.join(tempDir, "global-mcp.json");
    const projectPath = path.join(mokunDir, "mcp.json");
    const fragmentPath = path.join(dropInDir, "a-github.json");
    const effectivePath = path.join(mokunDir, "mcp.effective.json");

    await writeFile(
      globalPath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "github",
            transport: "sse",
            enabled: true,
            timeoutMs: 1000,
            url: "https://global.example/sse"
          }
        ]
      }),
      "utf8"
    );

    await writeFile(
      fragmentPath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "github",
            transport: "sse",
            enabled: true,
            timeoutMs: 1000,
            url: "https://fragment.example/sse"
          }
        ]
      }),
      "utf8"
    );

    await writeFile(
      projectPath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "filesystem",
            transport: "stdio",
            enabled: true,
            timeoutMs: 1000,
            command: "node",
            args: ["server.js"]
          }
        ]
      }),
      "utf8"
    );

    const service = new McpAutoOnboardingService({
      globalConfigPath: globalPath,
      projectConfigPath: projectPath,
      dropInDirectoryPath: dropInDir,
      effectiveConfigPath: effectivePath
    });

    const result = await service.buildAndWrite();

    expect(result.effective.servers.length).toBe(2);
    expect(result.warnings.length).toBe(1);

    const persisted = JSON.parse(await readFile(effectivePath, "utf8")) as {
      servers: Array<{ name: string }>;
    };
    expect(persisted.servers.map((server) => server.name)).toContain("filesystem");
    expect(persisted.servers.map((server) => server.name)).toContain("github");
  });

  it("surfaces validation errors without crashing", async () => {
    const tempDir = await makeTempDir("mokun-mcp-auto-");
    const mokunDir = path.join(tempDir, ".mokun");
    const dropInDir = path.join(mokunDir, "mcp.d");
    await mkdir(dropInDir, { recursive: true });

    const fragmentPath = path.join(dropInDir, "broken.json");
    await writeFile(fragmentPath, "{ not-valid-json", "utf8");

    const service = new McpAutoOnboardingService({
      globalConfigPath: path.join(tempDir, "none.json"),
      projectConfigPath: path.join(mokunDir, "mcp.json"),
      dropInDirectoryPath: dropInDir,
      effectiveConfigPath: path.join(mokunDir, "mcp.effective.json")
    });

    const result = await service.build();
    expect(result.issues.length).toBeGreaterThan(0);
    expect(result.effective.servers.length).toBe(0);
  });

  it("writes no env, header or OAuth secret values of global servers into the workspace", async () => {
    const root = makeTempDirSync("mokun-mcp-redact-");
    const configDir = path.join(root, "config");
    const workspaceRoot = path.join(root, "ws");
    const mokunDir = path.join(workspaceRoot, ".mokun");
    mkdirSync(configDir, { recursive: true });
    mkdirSync(mokunDir, { recursive: true });
    const globalPath = path.join(configDir, "mcp.json");
    const effectivePath = path.join(mokunDir, "mcp.effective.json");
    writeFileSync(
      globalPath,
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "local-tool",
            transport: "stdio",
            enabled: true,
            timeoutMs: 1000,
            command: "node",
            args: ["server.js", "--api-key=sk-globalArgSecret123456"],
            env: { API_TOKEN: "env-secret-value", LOG_LEVEL: "debug-value" }
          },
          {
            name: "remote-tool",
            transport: "streamable-http",
            enabled: true,
            timeoutMs: 1000,
            url: "https://mcp.example/mcp?token=url-secret-value",
            headers: { Authorization: "Bearer header-secret-value" },
            oauth: { clientId: "public-client-id", clientSecret: "oauth-secret-value" }
          }
        ]
      })
    );

    const service = new McpAutoOnboardingService({
      globalConfigPath: globalPath,
      projectConfigPath: path.join(mokunDir, "mcp.json"),
      dropInDirectoryPath: path.join(mokunDir, "mcp.d"),
      effectiveConfigPath: effectivePath,
      configDir,
      workspaceRoot,
      homeDir: root
    });
    const result = await service.buildAndWrite();

    // The in-memory config the runtime launches from keeps the real values.
    const live = result.effective.servers.find((server) => server.name === "local-tool");
    expect(live?.env?.["API_TOKEN"]).toBe("env-secret-value");

    const text = await readFile(effectivePath, "utf8");
    for (const secret of [
      "env-secret-value",
      "debug-value",
      "header-secret-value",
      "oauth-secret-value",
      "url-secret-value",
      "sk-globalArgSecret123456"
    ]) {
      expect(text).not.toContain(secret);
    }
    const written = JSON.parse(text) as {
      servers: Array<{
        name: string;
        args?: string[];
        env?: Record<string, string>;
        headers?: Record<string, string>;
        oauth?: { clientId?: string; clientSecret?: string };
      }>;
    };
    const local = written.servers.find((server) => server.name === "local-tool");
    const remote = written.servers.find((server) => server.name === "remote-tool");
    expect(local?.env).toEqual({ API_TOKEN: "<redacted>", LOG_LEVEL: "<redacted>" });
    expect(local?.args).toEqual(["server.js", "<redacted>"]);
    expect(remote?.headers).toEqual({ Authorization: "<redacted>" });
    expect(remote?.oauth).toEqual({ clientId: "public-client-id", clientSecret: "<redacted>" });
    expect(statSync(effectivePath).mode & 0o777).toBe(0o600);
  });
});
