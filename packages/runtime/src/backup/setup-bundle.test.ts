import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strToU8, zipSync, type Zippable } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import {
  loadImportedClaudeHooks,
  loadTrustedLayerHooks,
  setupImportedHooksPath
} from "../agent/hooks/hook-layers.js";
import type { SetupMcpServer } from "./setup-bundle-format.js";
import { exportSetupBundle, listSetupExportCandidates } from "./setup-bundle-export.js";
import { importSetupBundle } from "./setup-bundle-import.js";
import { previewSetupBundle } from "./setup-bundle-preview.js";
import { readSetupImports } from "./setup-import-ledger.js";

function write(file: string, content: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
}

/** The sender: one skill (with a script holding a token), a command, an agent, hooks, two MCP servers. */
function senderSetup() {
  const configDir = makeTempDirSync("mokun-setup-sender-");
  const skillDir = path.join(makeTempDirSync("mokun-setup-skills-"), "deploy-kit");
  write(
    path.join(skillDir, "SKILL.md"),
    "---\nname: deploy-kit\ndescription: Deploys\n---\nDeploy.\n"
  );
  write(
    path.join(skillDir, "scripts", "deploy.sh"),
    "#!/bin/sh\nDEPLOY_TOKEN=sk-abcdefghijklmnop123456\n"
  );
  write(path.join(skillDir, "reference.md"), "Run the deploy script.\n");
  write(
    path.join(configDir, "commands", "review.md"),
    "---\ndescription: Review\n---\nReview $ARGUMENTS\n"
  );
  write(
    path.join(configDir, "agents", "triage.md"),
    "---\nname: triage\ndescription: Sorts\n---\nTriage.\n"
  );
  write(path.join(configDir, "hooks.json"), {
    enabled: true,
    hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] }
  });
  const mcpServers: SetupMcpServer[] = [
    {
      name: "github",
      transport: "stdio",
      command: "npx",
      args: ["-y", "gh-mcp"],
      env: { GITHUB_TOKEN: "ghp_realtokenvalue1234567890", LOG_LEVEL: "info", HOME_DIR: "${HOME}" }
    },
    {
      name: "docs",
      transport: "streamable-http",
      url: "https://mcp.example.com/docs",
      headers: { Authorization: "Bearer abc.def.ghi123456" }
    }
  ];
  const candidates = listSetupExportCandidates({
    configDir,
    skills: [{ id: "deploy-kit", name: "deploy-kit", description: "Deploys", sourceDir: skillDir }],
    mcpServers
  });
  return { configDir, candidates };
}

const SELECT_ALL = {
  skills: ["deploy-kit"],
  commands: ["review"],
  agents: ["triage"],
  mcpServers: ["github", "docs"],
  hooks: true
};

function zipListing(archive: string): string[] {
  return execFileSync("unzip", ["-Z", "-1", archive], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

async function exportedBundle(): Promise<string> {
  const { candidates } = senderSetup();
  const destinationPath = path.join(makeTempDirSync("mokun-setup-out-"), "team.mokun-setup");
  const result = await exportSetupBundle({
    candidates,
    selection: SELECT_ALL,
    destinationPath,
    name: "Team setup",
    decisions: { "skill:deploy-kit#scripts/deploy.sh": "exclude" }
  });
  expect(result.status).toBe("written");
  return destinationPath;
}

function receiver(existingMcpServers: SetupMcpServer[] = []) {
  const configDir = makeTempDirSync("mokun-setup-receiver-");
  return {
    configDir,
    skillTargetRoot: path.join(makeTempDirSync("mokun-setup-target-"), "skills"),
    existingSkills: [],
    existingMcpServers
  };
}

describe("setup bundle export", () => {
  it("lists the user's commands, agents and hooks as candidates", () => {
    const { candidates } = senderSetup();
    expect(candidates.commands.map((c) => c.name)).toEqual(["review"]);
    expect(candidates.agents.map((a) => a.name)).toEqual(["triage"]);
    expect(candidates.hooks?.commandCount).toBe(1);
  });

  it("checks without a destination, so a client can ask before its save dialog", async () => {
    const { candidates } = senderSetup();
    const check = await exportSetupBundle({ candidates, selection: { commands: ["review"] } });
    expect(check).toEqual({ status: "ready", findings: [] });
    const pending = await exportSetupBundle({ candidates, selection: SELECT_ALL });
    expect(pending.status).toBe("needs_decisions");
  });

  it("writes nothing until every secret finding has a decision", async () => {
    const { candidates } = senderSetup();
    const destinationPath = path.join(makeTempDirSync("mokun-setup-out-"), "a.mokun-setup");
    const first = await exportSetupBundle({ candidates, selection: SELECT_ALL, destinationPath });
    expect(first.status).toBe("needs_decisions");
    const findings = first.findings.map((f) => `${f.id}${f.blocked ? " (blocked)" : ""}`);
    expect(findings).toEqual(
      expect.arrayContaining([
        "skill:deploy-kit#scripts/deploy.sh",
        "mcp:github#env.GITHUB_TOKEN (blocked)",
        "mcp:docs#headers.Authorization (blocked)"
      ])
    );
    expect(findings.some((f) => f.includes("LOG_LEVEL") || f.includes("HOME_DIR"))).toBe(false);
    expect(existsSync(destinationPath)).toBe(false);
  });

  it("drops excluded files and never ships MCP credentials", async () => {
    const archive = await exportedBundle();
    const entries = zipListing(archive);
    expect(entries).toEqual(
      expect.arrayContaining([
        "mokun-setup.json",
        "skills/deploy-kit/SKILL.md",
        "skills/deploy-kit/reference.md",
        "commands/review.md",
        "agents/triage.md",
        "hooks.json"
      ])
    );
    expect(entries).not.toContain("skills/deploy-kit/scripts/deploy.sh");
    const manifest = execFileSync("unzip", ["-p", archive, "mokun-setup.json"], {
      encoding: "utf8"
    });
    expect(manifest).not.toContain("ghp_realtokenvalue");
    expect(manifest).not.toContain("abc.def.ghi");
    const parsed = JSON.parse(manifest) as { mcpServers: SetupMcpServer[] };
    expect(parsed.mcpServers).toEqual([
      expect.objectContaining({
        name: "github",
        env: { GITHUB_TOKEN: "", LOG_LEVEL: "info", HOME_DIR: "${HOME}" },
        secretsRemoved: ["GITHUB_TOKEN"]
      }),
      expect.objectContaining({
        name: "docs",
        url: "https://mcp.example.com/docs",
        secretsRemoved: ["Authorization"]
      })
    ]);
  });
});

describe("setup bundle preview + import", () => {
  it("round-trips the manifest and installs through the owners, hooks untrusted", async () => {
    const archive = await exportedBundle();
    const targets = receiver();
    const preview = await previewSetupBundle({ ...targets, archivePath: archive });
    expect(preview.name).toBe("Team setup");
    expect(preview.items.map((i) => `${i.id}=${i.status}`)).toEqual([
      "skill:deploy-kit=new",
      "command:review=new",
      "agent:triage=new",
      "mcp:github=new",
      "mcp:docs=new",
      "hooks=new"
    ]);
    const github = preview.items.find((i) => i.id === "mcp:github");
    expect(github?.warnings.join(" ")).toMatch(/turned off.*GITHUB_TOKEN/s);
    expect(preview.items.find((i) => i.id === "mcp:docs")?.warnings.join(" ")).toMatch(/sign in/);
    expect(preview.items.find((i) => i.id === "hooks")?.warnings.join(" ")).toMatch(/approve/);

    const added: SetupMcpServer[] = [];
    const result = await importSetupBundle({
      ...targets,
      archivePath: archive,
      expectedDigest: preview.digest,
      addMcpServer: (server) => {
        added.push(server);
      }
    });
    expect(result.errors).toEqual([]);
    expect(result.installed.map((i) => i.id)).toHaveLength(6);
    expect(result.installedSkillIds).toEqual(["deploy-kit"]);
    expect(existsSync(path.join(targets.skillTargetRoot, "deploy-kit", "SKILL.md"))).toBe(true);
    expect(readFileSync(path.join(targets.configDir, "commands", "review.md"), "utf8")).toContain(
      "Review"
    );
    expect(existsSync(path.join(targets.configDir, "agents", "triage.md"))).toBe(true);
    expect(added.map((s) => [s.name, s.enabled])).toEqual([
      ["github", false],
      ["docs", false]
    ]);
    expect(added.every((s) => s.secretsRemoved === undefined)).toBe(true);

    const workspaceRoot = makeTempDirSync("mokun-setup-ws-");
    const imported = loadImportedClaudeHooks({
      configDir: targets.configDir,
      workspaceRoot,
      homeDir: makeTempDirSync("mokun-setup-home-")
    });
    expect(imported.parts.map(({ path: file }) => file)).toEqual([
      setupImportedHooksPath(targets.configDir)
    ]);
    expect(
      loadTrustedLayerHooks({
        configDir: targets.configDir,
        workspaceRoot,
        managedPath: path.join(workspaceRoot, "none.json")
      })
    ).toEqual([]);
    expect(readSetupImports(targets.configDir)).toHaveLength(1);
  });

  it("is idempotent: a second import of the same bundle adds nothing", async () => {
    const archive = await exportedBundle();
    const existing: SetupMcpServer[] = [];
    const targets = receiver(existing);
    const addMcpServer = (server: SetupMcpServer) => {
      existing.push(server);
    };
    const first = await previewSetupBundle({ ...targets, archivePath: archive });
    await importSetupBundle({
      ...targets,
      archivePath: archive,
      expectedDigest: first.digest,
      addMcpServer
    });
    const hooksBefore = readFileSync(setupImportedHooksPath(targets.configDir), "utf8");

    const second = await previewSetupBundle({ ...targets, archivePath: archive });
    expect(second.items.every((i) => i.status === "unchanged")).toBe(true);
    const result = await importSetupBundle({
      ...targets,
      archivePath: archive,
      expectedDigest: second.digest,
      addMcpServer
    });
    expect(result.installed).toEqual([]);
    expect(result.unchanged).toHaveLength(6);
    expect(existing).toHaveLength(2);
    expect(readFileSync(setupImportedHooksPath(targets.configDir), "utf8")).toBe(hooksBefore);
    expect(readSetupImports(targets.configDir)).toHaveLength(1);
  });

  it("replaces a conflicting item only when asked, and refuses a changed archive", async () => {
    const archive = await exportedBundle();
    const targets = receiver();
    const command = path.join(targets.configDir, "commands", "review.md");
    write(command, "My own review command\n");
    const preview = await previewSetupBundle({ ...targets, archivePath: archive });
    expect(preview.items.find((i) => i.id === "command:review")?.status).toBe("conflict");

    const noop = () => undefined;
    const kept = await importSetupBundle({
      ...targets,
      archivePath: archive,
      expectedDigest: preview.digest,
      skip: ["skill:deploy-kit", "mcp:github", "mcp:docs", "hooks", "agent:triage"],
      addMcpServer: noop
    });
    expect(kept.skipped).toContain("command:review");
    expect(readFileSync(command, "utf8")).toBe("My own review command\n");

    await importSetupBundle({
      ...targets,
      archivePath: archive,
      expectedDigest: preview.digest,
      replace: ["command:review"],
      addMcpServer: noop
    });
    expect(readFileSync(command, "utf8")).toContain("Review $ARGUMENTS");

    await expect(
      importSetupBundle({
        ...targets,
        archivePath: archive,
        expectedDigest: "0".repeat(64),
        addMcpServer: noop
      })
    ).rejects.toThrow(/changed since the preview/);
  });
});

describe("setup bundle import hardening", () => {
  function craft(files: Zippable): string {
    const archive = path.join(makeTempDirSync("mokun-setup-craft-"), "evil.mokun-setup");
    writeFileSync(archive, zipSync(files));
    return archive;
  }
  const manifest = strToU8(
    JSON.stringify({
      schemaVersion: 1,
      createdAt: "2030-01-01T00:00:00.000Z",
      skills: [],
      commands: [],
      agents: [],
      mcpServers: []
    })
  );

  it("refuses a changed archive before extracting anything", async () => {
    const archive = craft({ "mokun-setup.json": manifest });
    const targets = receiver();
    const preview = await previewSetupBundle({ ...targets, archivePath: archive });
    writeFileSync(archive, zipSync({ "mokun-setup.json": manifest, "extra.txt": strToU8("x") }));
    await expect(
      importSetupBundle({
        ...targets,
        archivePath: archive,
        expectedDigest: preview.digest,
        addMcpServer: () => undefined
      })
    ).rejects.toThrow(/changed since the preview/);
  });

  it("rejects a traversal entry and a link entry", async () => {
    const targets = receiver();
    const traversal = craft({ "mokun-setup.json": manifest, "../../escape.txt": strToU8("x") });
    await expect(previewSetupBundle({ ...targets, archivePath: traversal })).rejects.toThrow(
      /unsafe path/
    );
    const link = craft({
      "mokun-setup.json": manifest,
      "skills/x": [strToU8("/etc"), { os: 3, attrs: (0o120777 << 16) >>> 0 }]
    });
    await expect(previewSetupBundle({ ...targets, archivePath: link })).rejects.toThrow(
      /link or special/
    );
  });
});
