import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { defaultSettings } from "../agent/theme.js";
import {
  assertSafeZipListing,
  isUnsafeZipEntry,
  redactBackupJsonValue,
  shouldSkipBackupExport
} from "./backup-include.js";
import { rewriteAsVersion1 } from "./backup-test-fixtures.js";
import { exportMokunBackup, importMokunBackup } from "./mokun-backup.js";
import { makeTempDir } from "@mokun/core/test-support";

const tempRoots: string[] = [];

async function tempDir(prefix: string): Promise<string> {
  const dir = await makeTempDir(prefix);
  tempRoots.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("backup include / redaction", () => {
  it("omits logs and companion-token from the default zip", () => {
    expect(shouldSkipBackupExport("logs/runtime.log")).toBe(true);
    expect(shouldSkipBackupExport("logs/runtime.log", { includeLogs: true })).toBe(false);
    expect(shouldSkipBackupExport("companion-token")).toBe(true);
    expect(shouldSkipBackupExport("companion-token", { includeLogs: true })).toBe(true);
    // MCP OAuth tokens never leave the machine (sealed or plaintext).
    expect(shouldSkipBackupExport("mcp-oauth/linear.json")).toBe(true);
    expect(shouldSkipBackupExport("mcp-oauth/linear.json", { includeLogs: true })).toBe(true);
    expect(shouldSkipBackupExport("secrets/mcp-oauth-data-key.dpapi")).toBe(true);
    expect(shouldSkipBackupExport("sessions/abc.json")).toBe(false);
    expect(shouldSkipBackupExport("sessions/abc.json.pages.sqlite")).toBe(true);
    expect(shouldSkipBackupExport("sessions/abc.json.pages.sqlite-wal")).toBe(true);
    expect(shouldSkipBackupExport("sessions/abc.json.pages.sqlite-shm")).toBe(true);
    expect(shouldSkipBackupExport("sessions/abc.json.pages.sqlite-journal")).toBe(true);
    expect(shouldSkipBackupExport("memories.db")).toBe(true);
    expect(shouldSkipBackupExport("memories.db-wal")).toBe(true);
    expect(shouldSkipBackupExport("traces/run.jsonl")).toBe(true);
    expect(shouldSkipBackupExport("lsp/bin/tsserver")).toBe(true);
  });

  it("rejects zip-slip paths", () => {
    expect(isUnsafeZipEntry("../evil.json")).toBe(true);
    expect(isUnsafeZipEntry("/etc/passwd")).toBe(true);
    expect(isUnsafeZipEntry("sessions/ok.json")).toBe(false);
    expect(() => assertSafeZipListing(["sessions/a.json", "../outside"])).toThrow(/unsafe path/);
  });

  it("clears apiKey fields and sk- class secrets", () => {
    const redacted = redactBackupJsonValue({
      ...defaultSettings,
      providerApiKey: "sk-test-secret-key-value",
      settings: { openRouterApiKey: "secret-nested" }
    }) as Record<string, unknown>;
    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain("sk-test-secret-key-value");
    expect(serialized).not.toContain("secret-nested");
    expect(redacted.providerApiKey).toBe("");
  });
});

describe("mokun backup zip", () => {
  it("exports redacted JSON and merge-import keeps extra sessions", async () => {
    const configDir = await tempDir("mokun-backup-src-");
    mkdirSync(path.join(configDir, "sessions"), { recursive: true });
    mkdirSync(path.join(configDir, "logs"), { recursive: true });
    writeFileSync(
      path.join(configDir, "provider-settings.json"),
      JSON.stringify({ ...defaultSettings, providerApiKey: "sk-live-secret-aaaa" })
    );
    writeFileSync(
      path.join(configDir, "sessions", "keep-me.json"),
      JSON.stringify({ id: "keep-me", settings: { anthropicApiKey: "secret" }, messages: [] })
    );
    writeFileSync(path.join(configDir, "sessions", "keep-me.json.pages.sqlite"), "derived");
    writeFileSync(path.join(configDir, "logs", "runtime.log"), "noise");
    writeFileSync(path.join(configDir, "companion-token"), "live-secret-token");

    const destDir = await tempDir("mokun-backup-zip-");
    const zipPath = path.join(destDir, "mokun-backup.zip");
    const exported = await exportMokunBackup({ configDir, destinationPath: zipPath });
    expect(exported.bytes).toBeGreaterThan(0);

    const listing = execFileSync("unzip", ["-Z", "-1", zipPath], { encoding: "utf8" });
    expect(listing).toContain("mokun-backup.json");
    expect(listing).toContain("sessions/keep-me.json");
    expect(listing).not.toContain("pages.sqlite");
    expect(listing).not.toContain("runtime.log");
    expect(listing).not.toContain("companion-token");

    const extract = await tempDir("mokun-backup-peek-");
    execFileSync("unzip", ["-oq", zipPath, "-d", extract]);
    const settingsJson = JSON.parse(
      readFileSync(path.join(extract, "provider-settings.json"), "utf8")
    ) as { providerApiKey?: string };
    expect(settingsJson.providerApiKey).toBe("");
    expect(JSON.stringify(settingsJson)).not.toContain("<SECRET_");

    const envelope = redactBackupJsonValue({
      schemaVersion: 1,
      data: { id: "s1", settings: { openRouterApiKey: "sk-nested-secret" } }
    }) as { data: { settings: { openRouterApiKey?: string } } };
    expect(envelope.data.settings.openRouterApiKey).toBe("");

    unlinkSync(path.join(configDir, "sessions", "keep-me.json"));
    writeFileSync(
      path.join(configDir, "sessions", "newer.json"),
      JSON.stringify({ id: "newer", messages: [] })
    );
    await exportMokunBackup({ configDir, destinationPath: zipPath });
    const relisted = execFileSync("unzip", ["-Z", "-1", zipPath], { encoding: "utf8" });
    expect(relisted).toContain("sessions/newer.json");
    expect(relisted).not.toContain("sessions/keep-me.json");
    writeFileSync(path.join(extract, "sessions", "newer.json.pages.sqlite"), "stale index");
    execFileSync("zip", ["-q", zipPath, "sessions/newer.json.pages.sqlite"], { cwd: extract });
    rewriteAsVersion1(extract, zipPath);

    const target = await tempDir("mokun-backup-dst-");
    mkdirSync(path.join(target, "sessions"), { recursive: true });
    writeFileSync(
      path.join(target, "sessions", "extra-local.json"),
      JSON.stringify({ id: "extra-local", messages: [] })
    );
    writeFileSync(
      path.join(target, "sessions", "keep-me.json"),
      JSON.stringify({ id: "keep-me", title: "local-wins" })
    );

    const merged = await importMokunBackup({
      configDir: target,
      archivePath: zipPath,
      mode: "merge"
    });
    expect(merged.importedSessions).toBeGreaterThanOrEqual(1);
    expect(readFileSync(path.join(target, "sessions", "extra-local.json"), "utf8")).toContain(
      "extra-local"
    );
    expect(readFileSync(path.join(target, "sessions", "keep-me.json"), "utf8")).toContain(
      "local-wins"
    );
    expect(readFileSync(path.join(target, "sessions", "newer.json"), "utf8")).toContain("newer");
    expect(existsSync(path.join(target, "sessions", "newer.json.pages.sqlite"))).toBe(false);
  });

  it("replace does not write through a symlink inside the data folder", async () => {
    const source = await tempDir("mokun-backup-src-");
    mkdirSync(path.join(source, "skills"), { recursive: true });
    writeFileSync(path.join(source, "skills", "note.txt"), "from the archive");
    const zipPath = path.join(await tempDir("mokun-backup-zip-"), "backup.zip");
    await exportMokunBackup({ configDir: source, destinationPath: zipPath });

    const outside = await tempDir("mokun-backup-outside-");
    const victim = path.join(outside, "victim.txt");
    writeFileSync(victim, "must stay");
    const target = await tempDir("mokun-backup-dst-");
    mkdirSync(path.join(target, "skills"), { recursive: true });
    symlinkSync(victim, path.join(target, "skills", "note.txt"));

    await importMokunBackup({ configDir: target, archivePath: zipPath, mode: "replace" });

    expect(readFileSync(victim, "utf8")).toBe("must stay");
    expect(lstatSync(path.join(target, "skills", "note.txt")).isSymbolicLink()).toBe(false);
    expect(readFileSync(path.join(target, "skills", "note.txt"), "utf8")).toBe("from the archive");
  });

  it("replace refuses a directory link that leads out of the data folder", async () => {
    const source = await tempDir("mokun-backup-src-");
    mkdirSync(path.join(source, "skills"), { recursive: true });
    writeFileSync(path.join(source, "skills", "note.txt"), "from the archive");
    const zipPath = path.join(await tempDir("mokun-backup-zip-"), "backup.zip");
    await exportMokunBackup({ configDir: source, destinationPath: zipPath });

    const outside = await tempDir("mokun-backup-outside-");
    const target = await tempDir("mokun-backup-dst-");
    symlinkSync(outside, path.join(target, "skills"));

    await expect(
      importMokunBackup({ configDir: target, archivePath: zipPath, mode: "replace" })
    ).rejects.toThrow(/link out of the data folder/);
    expect(existsSync(path.join(outside, "note.txt"))).toBe(false);
  });
});
