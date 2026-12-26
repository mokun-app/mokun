import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getGlobalConfigDir } from "@mokun/core";
import { makeTempDir } from "@mokun/core/test-support";
import { defaultSettings } from "../settings/default-settings.js";
import { saveGlobalProviderSettings } from "../settings/global-provider-settings.js";
import { exportDiagnosticsBundle, resolveDiagnosticsLogDir } from "./diagnostics-export.js";

const now = new Date("2026-10-20T09:00:00.000Z");

function hasZip(): boolean {
  try {
    execFileSync("zip", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function unzipText(zipPath: string, entry: string): string {
  return execFileSync("unzip", ["-p", zipPath, entry], { encoding: "utf8" });
}

describe("resolveDiagnosticsLogDir", () => {
  it("prefers MOKUN_LOG_DIR and falls back to <config dir>/logs", () => {
    expect(
      resolveDiagnosticsLogDir({ env: { MOKUN_LOG_DIR: "/srv/logs" }, homeDir: "/Users/alice" })
    ).toBe("/srv/logs");
    expect(resolveDiagnosticsLogDir({ env: {}, platform: "darwin", homeDir: "/Users/alice" })).toBe(
      "/Users/alice/Library/Application Support/mokun/logs"
    );
  });
});

describe("exportDiagnosticsBundle", () => {
  it("refuses to write into the log folder", async () => {
    const logDir = await makeTempDir("mokun-diag-logs-");
    await expect(
      exportDiagnosticsBundle({
        outDir: path.join(logDir, "nested"),
        logDir,
        homeDir: logDir,
        env: {},
        now
      })
    ).rejects.toThrow(/outside the log folder/);
  });

  it("rejects a window that is not a positive number", async () => {
    const root = await makeTempDir("mokun-diag-");
    await expect(
      exportDiagnosticsBundle({ outDir: root, logDir: root + "-none", sinceHours: 0, now })
    ).rejects.toThrow(/sinceHours/);
  });

  it.runIf(hasZip())("zips a redacted timeline, system data and settings", async () => {
    const root = await makeTempDir("mokun-diag-");
    const homeDir = path.join(root, "home", "alice");
    const logDir = path.join(root, "logs");
    const outDir = path.join(root, "out");
    await mkdir(logDir, { recursive: true });
    await mkdir(homeDir, { recursive: true });
    await writeFile(
      path.join(logDir, "runtime.log.1"),
      [
        "2026-10-19T06:00:00.000Z pid=7 runtime older than the window",
        `2026-10-20T08:00:00.000Z pid=7 runtime [workspace] opening ${homeDir}/Taxes 2025/health-results.pdf`
      ].join("\n") + "\n"
    );
    await writeFile(
      path.join(logDir, "runtime.log"),
      [
        '{"ts":"2026-10-20T08:30:00.000Z","pid":7,"role":"runtime","tag":"ipc","msg":"auth","authToken":"4f2a9c1de07b4a6f8a3b5c7d9e1f2a3b"}',
        "2026-10-20T08:45:00.000Z pid=7 runtime [turn] failed ms=1520 status=429 ENOENT mail ada@example.com Bearer abcDEF123456.tokenvalue",
        "2026-10-20T08:46:00.000Z pid=7 runtime [turn] user said: my chest hurts, see https://clinic.example/records?id=7 and sk-abcdefghijklmnopqrstuvwx1234",
        "child process stderr line with my secret diary"
      ].join("\n") + "\n"
    );

    const configDir = getGlobalConfigDir({ platform: "linux", homeDir });
    saveGlobalProviderSettings(configDir, {
      ...defaultSettings,
      answerTone: "warm",
      providerUrl: "https://llm.internal.example.org/v1",
      aboutUser: "I teach physics in Lyon",
      responseInstructions: "Always cite a source"
    });

    const zipPath = await exportDiagnosticsBundle({
      outDir,
      logDir,
      homeDir,
      env: { MOKUN_SESSION_TIMING: "1", PATH: "/usr/bin", SECRET_THING: "must-not-appear" },
      platform: "linux",
      buildHash: "dev-0.1.0",
      now
    });

    expect(path.basename(zipPath)).toBe("mokun-diagnostics-20261020T090000Z.zip");
    const entries = execFileSync("unzip", ["-Z", "-1", zipPath], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .sort();
    expect(entries).toEqual(["README.txt", "settings.json", "system.json", "timeline.log"]);

    const timeline = unzipText(zipPath, "timeline.log");
    expect(timeline).not.toContain("older than the window");
    expect(timeline).toContain("[turn] failed ENOENT … ms=1520 status=429");
    expect(timeline).toContain("(+1 lines omitted)");
    for (const leaked of [
      "Taxes",
      "health-results",
      "chest",
      "clinic",
      "https://",
      "sk-abcdef",
      "diary",
      "alice",
      "@"
    ]) {
      expect(timeline).not.toContain(leaked);
    }
    expect(timeline).not.toContain("4f2a9c1de07b4a6f8a3b5c7d9e1f2a3b");
    expect(timeline).not.toContain("ada@example.com");
    expect(timeline).not.toContain("abcDEF123456");
    expect(timeline.indexOf("[workspace]")).toBeLessThan(timeline.indexOf("[ipc]"));

    const system = JSON.parse(unzipText(zipPath, "system.json")) as {
      mokun: { buildHash: string };
      envFlags: Record<string, string>;
    };
    expect(system.mokun.buildHash).toBe("dev-0.1.0");
    expect(system.envFlags).toEqual({ MOKUN_SESSION_TIMING: "1" });
    expect(unzipText(zipPath, "system.json")).not.toContain("execPath");
    expect(unzipText(zipPath, "README.txt")).toContain("What is NOT inside");
    expect(unzipText(zipPath, "system.json")).not.toContain("must-not-appear");

    const settings = unzipText(zipPath, "settings.json");
    expect(settings).toContain('"answerTone": "warm"');
    expect(settings).not.toContain("internal.example.org");
    expect(settings).toContain('"providerUrlTarget": "remote"');
    expect(settings).not.toContain("Lyon");
    expect(settings).not.toContain("cite a source");
  });
});
