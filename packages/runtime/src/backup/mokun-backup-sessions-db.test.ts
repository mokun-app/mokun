/**
 * Backup of the session database while a peer process (the other runtime on
 * the same disk) keeps writing it — real child processes, one temp HOME each.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import {
  getSessionsDir,
  listSessions,
  loadSession,
  saveSession
} from "../agent/session/session-store.js";
import { defaultSettings } from "../settings/app-settings.js";
import { rewriteAsVersion1 } from "./backup-test-fixtures.js";
import { exportMokunBackup, importMokunBackup } from "./mokun-backup.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");
const storeModule = pathToFileURL(path.join(here, "../agent/session/session-store.ts")).href;
const settingsModule = pathToFileURL(path.join(here, "../agent/theme.ts")).href;

const previousHome = process.env.HOME;

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

/** Point the in-process store at a fresh HOME; returns its Mokun data folder. */
async function useFreshHome(prefix: string): Promise<{ home: string; configDir: string }> {
  const home = await makeTempDir(prefix);
  process.env.HOME = home;
  return { home, configDir: path.dirname(getSessionsDir()) };
}

function saveChat(id: string, title: string, userTexts: string[] = ["hello"]): void {
  saveSession(
    id,
    { messages: userTexts.map((text, i) => ({ role: "user", text, createdAt: 1000 + i })) },
    defaultSettings
  );
  const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"));
  db.prepare("UPDATE sessions SET title = ? WHERE id = ?").run(title, id);
  db.close();
}

/** A peer process that keeps saving chats into the database of `home` until stopped. */
function startPeerWriter(home: string, tag: string): { stop: () => Promise<number> } {
  const source = `
    import { saveSession } from ${JSON.stringify(storeModule)};
    import { defaultSettings } from ${JSON.stringify(settingsModule)};
    let i = 0;
    let stopped = false;
    process.stdin.on("data", () => { stopped = true; });
    while (!stopped) {
      saveSession(${JSON.stringify(tag)} + "-" + i, { messages: [{ role: "user", text: "peer " + i, createdAt: 1 }] }, defaultSettings);
      i += 1;
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    console.log(String(i));
  `;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", source], {
    cwd: repoRoot,
    env: { ...process.env, HOME: home, NODE_NO_WARNINGS: "1" }
  });
  let out = "";
  child.stdout.on("data", (chunk) => (out += chunk));
  const closed = new Promise<void>((resolve) => child.on("close", () => resolve()));
  return {
    stop: async () => {
      child.stdin.write("stop");
      child.stdin.end();
      await closed;
      return Number(out.trim());
    }
  };
}

function rowIds(dbFile: string): string[] {
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    return (db.prepare("SELECT id FROM sessions ORDER BY id").all() as Array<{ id: string }>).map(
      (row) => row.id
    );
  } finally {
    db.close();
  }
}

describe("session database in a backup", () => {
  it("exports a consistent snapshot while a peer process writes", async () => {
    const { home, configDir } = await useFreshHome("mokun-backup-live-");
    saveChat("seed", "Seed chat");
    const peer = startPeerWriter(home, "peer");
    await new Promise((resolve) => setTimeout(resolve, 300));
    const out = await makeTempDir("mokun-backup-out-");
    const zip = path.join(out, "backup.zip");
    await exportMokunBackup({ configDir, destinationPath: zip });
    const written = await peer.stop();
    expect(written).toBeGreaterThan(0);

    const listing = execFileSync("unzip", ["-Z", "-1", zip], { encoding: "utf8" });
    expect(listing).toContain("sessions/sessions.db\n");
    expect(listing).not.toContain("sessions.db-wal");
    expect(listing).not.toContain("sessions.db-shm");

    const extract = await makeTempDir("mokun-backup-peek-");
    execFileSync("unzip", ["-oq", zip, "-d", extract]);
    const snapshot = path.join(extract, "sessions", "sessions.db");
    const db = new DatabaseSync(snapshot, { readOnly: true });
    try {
      expect(db.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
      const orphans = db
        .prepare(
          "SELECT count(*) AS n FROM messages WHERE session_id NOT IN (SELECT id FROM sessions)"
        )
        .get();
      expect(orphans).toEqual({ n: 0 });
    } finally {
      db.close();
    }
    expect(rowIds(snapshot)).toContain("seed");
  }, 60_000);

  async function backupWith(sessions: Array<[string, string]>): Promise<string> {
    const { configDir } = await useFreshHome("mokun-backup-src-");
    for (const [id, title] of sessions) saveChat(id, title);
    const out = await makeTempDir("mokun-backup-zip-");
    const zip = path.join(out, "backup.zip");
    await exportMokunBackup({ configDir, destinationPath: zip });
    return zip;
  }

  it("merge keeps DB-only sessions of both sides and the local row on a clash", async () => {
    const zip = await backupWith([
      ["backup-only", "From backup"],
      ["clash", "Backup title"]
    ]);
    const { home, configDir } = await useFreshHome("mokun-backup-dst-");
    saveChat("local-only", "Local only");
    saveChat("clash", "Local title");
    const peer = startPeerWriter(home, "peer");
    await new Promise((resolve) => setTimeout(resolve, 100));
    const result = await importMokunBackup({ configDir, archivePath: zip, mode: "merge" });
    await peer.stop();

    expect(result.importedSessions).toBe(1);
    expect(result.skippedSessions).toBe(1);
    const titles = new Map(listSessions().map((session) => [session.id, session.title]));
    expect(titles.get("backup-only")).toBe("From backup");
    expect(titles.get("local-only")).toBe("Local only");
    expect(titles.get("clash")).toBe("Local title");
    expect(loadSession("backup-only")?.messages).toHaveLength(1);
  }, 60_000);

  it("replace overwrites the same id, bumps its rev and keeps local-only sessions", async () => {
    const zip = await backupWith([["clash", "Backup title"]]);
    const { configDir } = await useFreshHome("mokun-backup-dst-");
    saveChat("local-only", "Local only");
    saveChat("clash", "Local title", ["one", "two"]);
    const before = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
    const localRev = (
      before.prepare("SELECT rev FROM sessions WHERE id = 'clash'").get() as { rev: number }
    ).rev;
    before.close();

    const result = await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });
    expect(result.importedSessions).toBe(1);
    const titles = new Map(listSessions().map((session) => [session.id, session.title]));
    expect(titles.get("clash")).toBe("Backup title");
    expect(titles.get("local-only")).toBe("Local only");
    expect(loadSession("clash")?.messages).toHaveLength(1);
    const after = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"), { readOnly: true });
    try {
      const row = after.prepare("SELECT rev FROM sessions WHERE id = 'clash'").get() as {
        rev: number;
      };
      expect(row.rev).toBeGreaterThan(localRev);
    } finally {
      after.close();
    }
  }, 60_000);
  it("replace lets a JSON-only entry replace the local row and counts only what was written", async () => {
    const zip = await backupWith([["snap", "Snapshot chat"]]);
    const extract = await makeTempDir("mokun-backup-edit-");
    execFileSync("unzip", ["-oq", zip, "-d", extract]);
    mkdirSync(path.join(extract, "sessions"), { recursive: true });
    const envelope = {
      schemaVersion: 1,
      data: {
        id: "json-only",
        title: "Backup title",
        messages: [{ role: "user", text: "from the archive", createdAt: 5 }],
        settings: {},
        createdAt: 1,
        updatedAt: 9
      }
    };
    writeFileSync(path.join(extract, "sessions", "json-only.json"), JSON.stringify(envelope));
    writeFileSync(
      path.join(extract, "sessions", "broken.json"),
      JSON.stringify({ id: "broken", messages: [] })
    );
    execFileSync("zip", ["-q", zip, "sessions/json-only.json", "sessions/broken.json"], {
      cwd: extract
    });
    rewriteAsVersion1(extract, zip);

    const { configDir } = await useFreshHome("mokun-backup-dst-");
    saveChat("json-only", "Local title", ["local one", "local two"]);
    const result = await importMokunBackup({ configDir, archivePath: zip, mode: "replace" });

    expect(result.importedSessions).toBe(2); // the snapshot's row + the replaced one
    const titles = new Map(listSessions().map((session) => [session.id, session.title]));
    expect(titles.get("json-only")).toBe("Backup title");
    expect(titles.has("broken")).toBe(false);
    expect(loadSession("json-only")?.messages.map((m) => m.text)).toEqual(["from the archive"]);
  }, 60_000);

  it("restores each chat with its preview line", async () => {
    const { configDir } = await useFreshHome("mokun-backup-src-");
    saveSession(
      "menu",
      {
        messages: [
          { role: "user", text: "plan the menu", createdAt: 1 },
          { role: "assistant", text: "Three courses, dessert last.", createdAt: 2 }
        ]
      },
      defaultSettings
    );
    const previewOf = () => listSessions().find((session) => session.id === "menu")?.preview;
    const saved = previewOf();
    expect(saved).toContain("Three courses");
    const zip = path.join(await makeTempDir("mokun-backup-zip-"), "backup.zip");
    await exportMokunBackup({ configDir, destinationPath: zip });

    const target = await useFreshHome("mokun-backup-dst-");
    await importMokunBackup({ configDir: target.configDir, archivePath: zip, mode: "merge" });

    expect(previewOf()).toBe(saved);
  }, 60_000);
});
