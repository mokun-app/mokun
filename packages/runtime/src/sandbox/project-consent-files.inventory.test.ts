import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CONSENT_BEARING_CONFIG_DIRECTORIES,
  CONSENT_BEARING_CONFIG_PATHS
} from "../agent/policy/path-boundary-consent.js";
import { evaluatePathBoundary } from "../agent/policy/path-boundary-policy.js";
import { FOREIGN_MCP_CONFIG_FILES } from "../mcp/foreign-repo-config.js";
import { claudeHookImportPaths } from "../agent/hooks/hook-layers.js";
import { getProjectHooksPath } from "../agent/hooks/project-hooks.js";
import { permissionSettingsFiles } from "../permissions/permission-settings.js";
import { getProjectSettingsPath } from "../settings/settings-persistence.js";
import { validateWriteTarget } from "../workspace/guards.js";
import { PROJECT_CONSENT_ENTRIES, SANDBOX_LOCKED_CONSENT_ENTRIES } from "../utils/path-identity.js";
import { canonicalizeSandboxPath } from "./cache-paths.js";
import { projectConsentPaths } from "./project-protected-paths.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const entryPath = (root: string, entry: (typeof PROJECT_CONSENT_ENTRIES)[number]) =>
  path.join(root, ...entry.segments);

/** Every project file the runtime loads as rules, settings, hooks or consent, read off the loaders. */
function loadedProjectFiles(root: string): string[] {
  const home = path.join(root, "..", "nohome");
  const inside = (file: string) => path.relative(root, file).split(path.sep).join("/");
  return [
    ...permissionSettingsFiles({
      configDir: path.join(home, "cfg"),
      workspaceRoot: root,
      homeDir: home
    })
      .map((file) => file.path)
      .filter((file) => !path.relative(root, file).startsWith("..")),
    ...claudeHookImportPaths({
      configDir: path.join(home, "cfg"),
      workspaceRoot: root,
      homeDir: home
    }),
    getProjectHooksPath(root),
    getProjectSettingsPath(root),
    ...FOREIGN_MCP_CONFIG_FILES.map((rel) => path.join(root, ...rel.split("/")))
  ]
    .filter((file) => !path.relative(root, file).startsWith(".."))
    .map(inside);
}

describe("project consent files: one declaration", () => {
  it("covers every project file a loader reads as rules, settings, hooks or consent", () => {
    const root = path.join(os.tmpdir(), "consent-inventory-proj");
    const declared = new Set(PROJECT_CONSENT_ENTRIES.map((e) => e.segments.join("/")));
    const loaded = loadedProjectFiles(root);
    expect(loaded.length).toBeGreaterThanOrEqual(6);
    for (const file of loaded) expect(declared, file).toContain(file);
  });

  it("asks the user before a tool writes another tool's MCP config file", () => {
    const root = path.join(os.tmpdir(), "consent-inventory-foreign-mcp");
    for (const rel of FOREIGN_MCP_CONFIG_FILES) {
      const verdict = evaluatePathBoundary({
        path: rel,
        toolName: "workspace_create",
        workspaceRoot: root
      });
      expect(verdict.decision, rel).toBe("ask");
      expect(verdict.alwaysAsk, rel).toBe(true);
    }
  });

  it("feeds the consent-ask lists of the write plane from the same entries", () => {
    for (const entry of PROJECT_CONSENT_ENTRIES.filter((e) => e.toolWrite === "consent")) {
      const joined = entry.segments.join("/");
      const list =
        entry.kind === "file" ? CONSENT_BEARING_CONFIG_PATHS : CONSENT_BEARING_CONFIG_DIRECTORIES;
      expect(list, joined).toContain(joined);
    }
  });

  it("assigns every entry a layer; committed ones are shared, untracked ones locked", () => {
    for (const entry of PROJECT_CONSENT_ENTRIES) {
      expect(["local", "definitions", "shared"], entry.segments.join("/")).toContain(entry.layer);
    }
    const layerOf = (...segments: string[]) =>
      PROJECT_CONSENT_ENTRIES.find((e) => e.segments.join("/") === segments.join("/"))?.layer;
    expect(layerOf(".mokun", "permissions.local.json")).toBe("local");
    expect(layerOf(".claude", "settings.local.json")).toBe("local");
    expect(layerOf(".mokun", "settings.json")).toBe("shared");
    expect(layerOf(".claude", "settings.json")).toBe("shared");
    expect(SANDBOX_LOCKED_CONSENT_ENTRIES.every((e) => e.layer !== "shared")).toBe(true);
  });

  it("is denied by all three adapters, every locked entry; shared ones stay writable", async () => {
    const home = fs.realpathSync(makeTempDirSync("mokun-consent-home-"));
    vi.spyOn(os, "homedir").mockReturnValue(home);
    const root = path.join(home, "proj");
    fs.mkdirSync(root, { recursive: true });
    for (const entry of PROJECT_CONSENT_ENTRIES) {
      const target = entryPath(canonicalizeSandboxPath(root), entry);
      fs.mkdirSync(entry.kind === "dir" ? target : path.dirname(target), { recursive: true });
      if (entry.kind === "file") fs.writeFileSync(target, "{}");
    }
    const bin = makeTempDirSync("mokun-consent-bwrap-");
    fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
    vi.stubEnv("MOKUN_SRT_WIN", process.execPath);
    const { buildSeatbeltProfile } = await import("./profile-generator.js");
    const { buildBwrapArgv } = await import("./linux-bwrap.js");
    const { windowsProjectDenies } = await import("./windows-project-denies.js");

    const input = { workspaceRoot: root, fullNetwork: false };
    const profile = buildSeatbeltProfile(input);
    const { argv } = buildBwrapArgv(input, ["/bin/sh"]);
    const denied = windowsProjectDenies(input).denyWrite;
    const { dirs, files } = projectConsentPaths(root);
    expect(dirs.length + files.length).toBe(SANDBOX_LOCKED_CONSENT_ENTRIES.length);
    for (const entry of PROJECT_CONSENT_ENTRIES.filter((e) => e.layer === "shared")) {
      const target = entryPath(canonicalizeSandboxPath(root), entry);
      expect(profile, target).not.toContain(`"${target}"`);
      expect(denied, target).not.toContain(target);
      expect(argv, target).not.toContain(target);
    }
    for (const target of [...dirs, ...files]) {
      expect(profile, target).toContain(
        `(deny file-write* (${dirs.includes(target) ? "subpath" : "literal"} "${target}"))`
      );
      expect(
        argv.some((a, i) => a === "--ro-bind" && argv[i + 1] === target),
        target
      ).toBe(true);
      expect(denied, target).toContain(target);
    }
    for (const file of files) {
      expect(profile, file).toContain(`(deny file-write-unlink (literal "${file}"))`);
    }
  });
});

describe("a final-component link to a project consent file", () => {
  it.each(PROJECT_CONSENT_ENTRIES.filter((e) => e.kind === "file"))(
    "is judged like the direct path: $segments",
    (entry) => {
      const root = fs.realpathSync(makeTempDirSync("mokun-consent-link-"));
      const real = entryPath(root, entry);
      fs.mkdirSync(path.dirname(real), { recursive: true });
      fs.writeFileSync(real, "{}");
      fs.symlinkSync(real, path.join(root, "notes.txt"));

      const direct = evaluatePathBoundary({
        path: entry.segments.join("/"),
        toolName: "workspace_edit",
        workspaceRoot: root
      });
      const viaLink = evaluatePathBoundary({
        path: "notes.txt",
        toolName: "workspace_edit",
        workspaceRoot: root
      });
      expect(direct.decision).not.toBe("allow");
      expect(viaLink.decision).toBe(direct.decision);

      if (entry.toolWrite === "refused") {
        expect(() => validateWriteTarget(root, "notes.txt")).toThrow(/Refused/);
      } else {
        expect(() => validateWriteTarget(root, "notes.txt")).not.toThrow();
      }
    }
  );

  it("leaves the direct path to the user's editors", () => {
    const root = fs.realpathSync(makeTempDirSync("mokun-consent-direct-"));
    fs.mkdirSync(path.join(root, ".mokun"));
    fs.writeFileSync(path.join(root, ".mokun", "settings.json"), "{}");
    expect(() => validateWriteTarget(root, ".mokun/settings.json")).not.toThrow();
  });
});
