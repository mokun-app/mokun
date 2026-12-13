import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { getNodeStackManifest, NODE_STACK_MANIFESTS } from "./node-manifest.js";
import { getBootstrapStackStatus } from "./bootstrap.js";
import { makeTempDir } from "@mokun/core/test-support";

vi.mock("./run-command.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./run-command.js")>();
  return {
    ...actual,
    runCommand: vi.fn(async () => ({
      code: 1,
      stdout: "",
      stderr: "offline fixture: install intentionally skipped"
    }))
  };
});

describe("stack bootstrap", () => {
  it("reports missing stack on empty workspace", async () => {
    const root = await makeTempDir("mokun-bootstrap-status-");
    try {
      const status = await getBootstrapStackStatus(root);
      expect(status.ok).toBe(false);
      expect(status.message).toContain("workspace_bootstrap_stack");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("refuses a mistyped stack id with the valid ids instead of inferring another stack", async () => {
    const root = await makeTempDir("mokun-bootstrap-typo-");
    const { bootstrapStack } = await import("./bootstrap.js");
    const result = await bootstrapStack(root, {
      action: "bootstrap",
      stack: "nextt-app"
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain('Unknown stack "nextt-app"');
    expect(result.error).toContain("next-app");
    expect(result.filesWritten ?? []).toEqual([]);
  });

  it("answers a call without a stack id with the catalog and scaffolds nothing", async () => {
    const root = await makeTempDir("mokun-bootstrap-catalog-");
    const { bootstrapStack, listAllStackSummaries } = await import("./bootstrap.js");
    for (const stack of [undefined, "auto", ""]) {
      const result = await bootstrapStack(root, {
        action: "bootstrap",
        ...(stack !== undefined ? { stack } : {})
      });
      expect(result.ok).toBe(true);
      expect(result.filesWritten ?? []).toEqual([]);
      for (const summary of listAllStackSummaries()) {
        expect(result.message).toContain(`- ${summary.id}:`);
      }
    }
    expect(await readdir(root)).toEqual([]);
  });

  it("manifests use exact versions without semver ranges", () => {
    for (const manifest of Object.values(NODE_STACK_MANIFESTS)) {
      for (const version of [
        ...Object.values(manifest.dependencies),
        ...Object.values(manifest.devDependencies)
      ]) {
        expect(version).not.toMatch(/^[\^~>=]/);
      }
    }
    const full = getNodeStackManifest("next-fullstack");
    expect(full?.dependencies.next).toBe("15.5.6");
    expect(full?.dependencies["@prisma/client"]).toBe("6.10.1");
    expect(full?.dependencies["iron-session"]).toBe("8.0.4");
  });

  it("writes package.json shape before an unavailable install", async () => {
    const root = await makeTempDir("mokun-bootstrap-write-");
    try {
      const { bootstrapStack } = await import("./bootstrap.js");
      const result = await bootstrapStack(root, {
        action: "bootstrap",
        stack: "next-app"
      });
      const raw = await readFile(path.join(root, "package.json"), "utf8");
      const pkg = JSON.parse(raw) as { dependencies: Record<string, string> };
      expect(pkg.dependencies.next).toBe("15.5.6");
      expect(result.filesWritten).toContain("package.json");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120_000);

  it("leaves an unparseable package.json untouched and says what to do", async () => {
    const root = await makeTempDir("mokun-bootstrap-broken-");
    const broken = '{ "name": "mine", "dependencies": { "left-pad": ';
    await writeFile(path.join(root, "package.json"), broken, "utf8");
    const { bootstrapStack } = await import("./bootstrap.js");
    const result = await bootstrapStack(root, { action: "bootstrap", stack: "next-app" });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not a valid JSON object");
    await expect(readFile(path.join(root, "package.json"), "utf8")).resolves.toBe(broken);
  });

  it("adds only missing fields to an existing package.json", async () => {
    const { mergeMissingManifestFields } = await import("./executor-node.js");
    const merged = mergeMissingManifestFields(
      {
        name: "mine",
        scripts: { dev: "custom" },
        dependencies: { next: "14.0.0", zod: "3.0.0" }
      },
      {
        name: "other",
        scripts: { dev: "next dev", build: "next build" },
        dependencies: { next: "15.5.6", react: "19.0.0" },
        devDependencies: { typescript: "5.0.0" }
      }
    );
    expect(merged).toEqual({
      name: "mine",
      scripts: { dev: "custom", build: "next build" },
      dependencies: { next: "14.0.0", zod: "3.0.0", react: "19.0.0" },
      devDependencies: { typescript: "5.0.0" }
    });
  });
});
