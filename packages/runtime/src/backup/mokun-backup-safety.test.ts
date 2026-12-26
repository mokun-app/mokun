/**
 * The backup contract: sealed with a password, verified before anything is
 * written, applied all-or-nothing, and exact where it can be.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { handleBackupAction } from "../ipc/processors/backup-processor.js";
import { ensureSessionDb } from "../sessions/session-db.js";
import { getSessionsDir, saveSession } from "../sessions/session-store.js";
import { defaultSettings } from "../settings/default-settings.js";
import { MemoryStore } from "../memory/memory-store.js";
import { BackupCryptoError, decryptBackupFile, encryptBackupFile } from "./backup-crypto.js";
import { rewriteAsVersion1 } from "./backup-test-fixtures.js";
import { exportMokunBackup, importMokunBackup } from "./mokun-backup.js";
import { RestoreInterrupted } from "./backup-restore.js";
import {
  recoverInterruptedRestore,
  undoMokunRestore,
  undoDirFor
} from "./backup-restore-journal.js";

const PASSWORD = "correct horse battery";
const RAW_KEY = `sk-${"Ab12".repeat(8)}`;
const previousHome = process.env.HOME;
const cleanup: string[] = [];

afterEach(async () => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function scratch(prefix: string): Promise<string> {
  const dir = await makeTempDir(prefix);
  cleanup.push(dir);
  return dir;
}

interface DataDir {
  configDir: string;
  projectRoot: string;
}

/** A plan as the store writes it: envelope 3 around inner schema 2. */
const EMPTY_PLAN = {
  schemaVersion: 3,
  data: { schemaVersion: 2, activeEpochId: null, epochs: [] }
};

/** A data folder (the store's own, via HOME) with chats, memory, files and a project workplan. */
async function makeData(
  label: string,
  chats: Array<[id: string, text: string]>,
  files: Record<string, string | Buffer> = {}
): Promise<DataDir> {
  const home = await scratch(`mokun-safety-${label}-`);
  process.env.HOME = home;
  const configDir = path.dirname(getSessionsDir());
  const projectRoot = await scratch(`mokun-safety-project-${label}-`);
  ensureSessionDb();
  for (const [id, text] of chats) {
    saveSession(id, { messages: [{ role: "user", text, createdAt: 1000 }] }, defaultSettings);
  }
  const db = new DatabaseSync(path.join(getSessionsDir(), "sessions.db"));
  db.prepare("UPDATE sessions SET workspace_root = ?").run(projectRoot);
  db.close();
  const store = new MemoryStore({ dbPath: path.join(configDir, "memories.db") });
  store.create({
    workspaceHash: "ws",
    sessionId: "s",
    category: "fact",
    topic: `${label}-topic`,
    content: `note ${label}`
  });
  store.close();
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(configDir, rel)), { recursive: true });
    writeFileSync(path.join(configDir, rel), content);
  }
  mkdirSync(path.join(projectRoot, ".mokun", "sessions", "chat-a"), { recursive: true });
  writeFileSync(
    path.join(projectRoot, ".mokun", "workplan.json"),
    JSON.stringify({ ...EMPTY_PLAN, goal: label })
  );
  writeFileSync(
    path.join(projectRoot, ".mokun", "sessions", "chat-a", "workplan.json"),
    JSON.stringify({ ...EMPTY_PLAN, goal: `${label}-chat` })
  );
  return { configDir, projectRoot };
}

function rawMessage(configDir: string, id: string, text: string): void {
  const db = new DatabaseSync(path.join(configDir, "sessions", "sessions.db"));
  db.prepare("UPDATE messages SET message_json = ? WHERE session_id = ?").run(
    JSON.stringify({ role: "user", text, createdAt: 1000 }),
    id
  );
  db.close();
}

function listTree(root: string, skip: (rel: string) => boolean): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const abs = path.join(entry.parentPath, entry.name);
    const rel = path.relative(root, abs).split(path.sep).join("/");
    if (skip(rel)) continue;
    out[rel] = createHash("sha256").update(readFileSync(abs)).digest("hex");
  }
  return out;
}

const isDbFile = (rel: string): boolean => /^(sessions\/sessions\.db|memories\.db)/.test(rel);

/** Everything a restore may touch, readable without the stores. */
function fingerprint({ configDir, projectRoot }: DataDir): unknown {
  const sessions = new DatabaseSync(path.join(configDir, "sessions", "sessions.db"), {
    readOnly: true
  });
  const memory = new DatabaseSync(path.join(configDir, "memories.db"), { readOnly: true });
  try {
    return {
      files: listTree(configDir, isDbFile),
      project: listTree(projectRoot, () => false),
      chats: sessions
        .prepare(
          "SELECT s.id, s.rev, m.message_json FROM sessions s JOIN messages m ON m.session_id = s.id ORDER BY s.id, m.seq"
        )
        .all()
        .map((row) => ({ ...row })),
      memories: memory
        .prepare("SELECT topic, content FROM live_memories ORDER BY topic")
        .all()
        .map((row) => ({ ...row }))
    };
  } finally {
    sessions.close();
    memory.close();
  }
}

async function exportTo(data: DataDir, password?: string): Promise<string> {
  const zip = path.join(await scratch("mokun-safety-zip-"), "backup.zip");
  await exportMokunBackup({
    configDir: data.configDir,
    destinationPath: zip,
    ...(password ? { password } : {})
  });
  return zip;
}

describe("backup encryption", () => {
  it("round-trips several chunks and an empty file", async () => {
    const dir = await scratch("mokun-crypto-");
    const plain = path.join(dir, "plain.bin");
    const body = Buffer.alloc(2_500_000);
    for (let i = 0; i < body.length; i += 1) body[i] = (i * 31) % 251;
    writeFileSync(plain, body);
    await encryptBackupFile(plain, path.join(dir, "sealed"), PASSWORD);
    await decryptBackupFile(path.join(dir, "sealed"), path.join(dir, "opened"), PASSWORD);
    expect(readFileSync(path.join(dir, "opened")).equals(body)).toBe(true);

    writeFileSync(plain, "");
    await encryptBackupFile(plain, path.join(dir, "sealed-empty"), PASSWORD);
    await decryptBackupFile(
      path.join(dir, "sealed-empty"),
      path.join(dir, "opened-empty"),
      PASSWORD
    );
    expect(readFileSync(path.join(dir, "opened-empty")).length).toBe(0);
  });

  it("names a wrong or missing password, damage and truncation apart", async () => {
    const dir = await scratch("mokun-crypto-");
    const plain = path.join(dir, "plain.bin");
    writeFileSync(plain, Buffer.alloc(2_200_000, 7));
    const sealed = path.join(dir, "sealed");
    await encryptBackupFile(plain, sealed, PASSWORD);
    const open = (file: string, password?: string): Promise<void> =>
      decryptBackupFile(file, path.join(dir, "out"), password);
    const code = async (work: Promise<void>): Promise<string | undefined> =>
      work.then(
        () => undefined,
        (error: unknown) => (error as BackupCryptoError).code
      );

    expect(await code(open(sealed))).toBe("password_required");
    expect(await code(open(sealed, "not the password"))).toBe("wrong_password");

    const bytes = readFileSync(sealed);
    const flipped = Buffer.from(bytes);
    flipped[bytes.length - 40] = (flipped[bytes.length - 40] ?? 0) ^ 1;
    writeFileSync(path.join(dir, "flipped"), flipped);
    expect(await code(open(path.join(dir, "flipped"), PASSWORD))).toBe("corrupt");

    // Dropping the final chunk leaves valid chunks that are no longer last.
    writeFileSync(path.join(dir, "cut"), bytes.subarray(0, 36 + 2 * (1024 * 1024 + 16)));
    expect(await code(open(path.join(dir, "cut"), PASSWORD))).toBe("corrupt");
    expect(existsSync(path.join(dir, "out"))).toBe(false);

    await expect(encryptBackupFile(plain, path.join(dir, "weak"), "short")).rejects.toMatchObject({
      code: "password_too_short"
    });
  });
});

describe("backup round trip", () => {
  it("restores chats, attachments, memory, settings, grants and workplans exactly when sealed", async () => {
    const files = {
      "attachments/a1/photo.bin": Buffer.from([0, 1, 2, 250, 251, 252]),
      "provider-settings.json": JSON.stringify({ ...defaultSettings, providerApiKey: RAW_KEY }),
      "grants.json": JSON.stringify({ allow: ["read:/invented/project"], note: `token ${RAW_KEY}` })
    };
    const source = await makeData(
      "source",
      [
        ["chat-one", "hello"],
        ["chat-two", "second"]
      ],
      files
    );
    rawMessage(source.configDir, "chat-one", `my key is ${RAW_KEY}`);
    const zip = await exportTo(source, PASSWORD);

    const head = readFileSync(zip).subarray(0, 8).toString("ascii");
    expect(head).toBe("MOKUNENC");
    expect(() => execFileSync("unzip", ["-Z", "-1", zip], { stdio: "pipe" })).toThrow();
    expect(readFileSync(zip).includes(Buffer.from(RAW_KEY))).toBe(false);

    const original = fingerprint(source) as Record<string, any>;
    // Workplans only return to project folders that exist: remove them to see them come back.
    await rm(path.join(source.projectRoot, ".mokun"), { recursive: true, force: true });
    const targetDir = await scratch("mokun-safety-empty-");
    const result = await importMokunBackup({
      configDir: targetDir,
      archivePath: zip,
      mode: "replace",
      password: PASSWORD
    });
    expect(result.importedSessions).toBe(2);
    expect(result.memoryDb).toBe("restored");
    // A fresh machine knows no project folder, so no workplan is written into one.
    expect(result.projectStateFiles).toBe(0);
    expect(result.skippedProjectRoots).toEqual([source.projectRoot]);

    const restored = fingerprint({
      configDir: targetDir,
      projectRoot: source.projectRoot
    }) as Record<string, any>;
    expect(restored.chats).toEqual(original.chats);
    expect(JSON.stringify(restored.chats)).toContain(RAW_KEY);
    expect(restored.memories).toEqual(original.memories);
    expect(restored.project).toEqual({});
    // API keys in settings stay out on purpose; everything else is byte-identical.
    const { "provider-settings.json": _settings, ...sourceFiles } = original.files;
    const { "provider-settings.json": _restored, ...gotAll } = restored.files;
    // The workplans of the unknown folder wait in the data folder, with its root.
    const stagedNames = Object.keys(gotAll).filter((name) =>
      name.startsWith("restored-workplans/")
    );
    expect(stagedNames.map((name) => name.split("/").slice(2).join("/")).sort()).toEqual([
      ".mokun/sessions/chat-a/workplan.json",
      ".mokun/workplan.json",
      "root.json"
    ]);
    const gotFiles = Object.fromEntries(
      Object.entries(gotAll).filter(([name]) => !name.startsWith("restored-workplans/"))
    );
    expect(gotFiles).toEqual(sourceFiles);
    const restoredSettings = JSON.parse(
      readFileSync(path.join(targetDir, "provider-settings.json"), "utf8")
    );
    expect(restoredSettings.providerApiKey).toBe("");
    expect(readFileSync(path.join(targetDir, "grants.json"), "utf8")).toContain(RAW_KEY);
  }, 60_000);

  it("without a password redacts the chat database and says so", async () => {
    const source = await makeData("source", [["chat-one", "hello"]]);
    rawMessage(source.configDir, "chat-one", `my key is ${RAW_KEY}`);
    const zip = await exportTo(source);
    const peek = await scratch("mokun-safety-peek-");
    execFileSync("unzip", ["-oq", zip, "-d", peek]);
    const db = new DatabaseSync(path.join(peek, "sessions", "sessions.db"), { readOnly: true });
    const text = JSON.stringify(db.prepare("SELECT message_json FROM messages").all());
    db.close();
    expect(text).not.toContain(RAW_KEY);
    expect(text).toContain("<SECRET_");
    expect(JSON.parse(readFileSync(path.join(peek, "mokun-backup.json"), "utf8")).redaction).toBe(
      "secrets"
    );
  });

  it("returns workplans to the project folders its chats name", async () => {
    const source = await makeData("source", [["chat-one", "hello"]]);
    const zip = await exportTo(source, PASSWORD);
    const peek = await scratch("mokun-safety-peek-");
    const plain = await exportTo(source);
    execFileSync("unzip", ["-oq", plain, "-d", peek]);
    expect(
      Object.keys(JSON.parse(readFileSync(path.join(peek, "mokun-backup.json"), "utf8")).files)
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^project-state\/[0-9a-f]{16}\/\.mokun\/workplan\.json$/)
      ])
    );

    const target = await makeData("target", [["other", "x"]]);
    const targetDb = new DatabaseSync(path.join(target.configDir, "sessions", "sessions.db"));
    targetDb.prepare("UPDATE sessions SET workspace_root = ?").run(source.projectRoot);
    targetDb.close();
    await rm(path.join(source.projectRoot, ".mokun"), { recursive: true, force: true });
    const result = await importMokunBackup({
      configDir: target.configDir,
      archivePath: zip,
      mode: "replace",
      password: PASSWORD
    });
    expect(result.projectStateFiles).toBe(2);
    expect(
      readFileSync(path.join(source.projectRoot, ".mokun", "workplan.json"), "utf8")
    ).toContain("source");
  });

  it("writes a workplan only into a folder this machine knew and only when it is a workplan", async () => {
    const source = await makeData("source", [["chat-one", "hello"]]);
    const zip = await exportTo(source);
    const stage = await scratch("mokun-safety-forge-");
    execFileSync("unzip", ["-oq", zip, "-d", stage]);
    const manifestPath = path.join(stage, "mokun-backup.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const bystander = await scratch("mokun-safety-bystander-");
    const unknownId = "0123456789abcdef";
    manifest.projects.push({ id: unknownId, root: bystander });
    const forged = path.join(stage, "project-state", unknownId, ".mokun");
    mkdirSync(forged, { recursive: true });
    writeFileSync(path.join(forged, "workplan.json"), JSON.stringify(EMPTY_PLAN));
    manifest.files[`project-state/${unknownId}/.mokun/workplan.json`] = {
      sha256: createHash("sha256").update(JSON.stringify(EMPTY_PLAN)).digest("hex"),
      bytes: JSON.stringify(EMPTY_PLAN).length
    };
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const forgedZip = path.join(await scratch("mokun-safety-forged-out-"), "forged.zip");
    execFileSync("zip", ["-qr", forgedZip, "."], { cwd: stage });

    const target = await makeData("target", [["other", "x"]]);
    const result = await importMokunBackup({
      configDir: target.configDir,
      archivePath: forgedZip,
      mode: "replace"
    });
    expect(result.skippedProjectRoots).toContain(bystander);
    expect(existsSync(path.join(bystander, ".mokun"))).toBe(false);
  });
});

describe("staged workplans on restore", () => {
  it("a replace restore sets plans staged by an earlier restore aside, undo brings them back", async () => {
    const source = await makeData("source", [["chat-one", "hello"]]);
    const zip = await exportTo(source);
    const target = await makeData("target", [["other", "x"]]);
    const old = path.join(target.configDir, "restored-workplans", "0123456789abcdef");
    mkdirSync(old, { recursive: true });
    writeFileSync(path.join(old, "root.json"), JSON.stringify({ root: "/invented/old-project" }));

    await importMokunBackup({ configDir: target.configDir, archivePath: zip, mode: "replace" });
    expect(existsSync(old)).toBe(false);

    await undoMokunRestore(target.configDir);
    expect(existsSync(path.join(old, "root.json"))).toBe(true);
  });
});

describe("restore verification", () => {
  it("refuses a changed file before writing anything", async () => {
    const source = await makeData("source", [["chat-one", "hello"]], { "notes/a.txt": "original" });
    const zip = await exportTo(source);
    const peek = await scratch("mokun-safety-peek-");
    execFileSync("unzip", ["-oq", zip, "-d", peek]);
    writeFileSync(path.join(peek, "notes", "a.txt"), "tampered");
    execFileSync("zip", ["-q", zip, "notes/a.txt"], { cwd: peek });

    const target = await makeData("target", [["local", "keep"]], { "notes/a.txt": "local" });
    const before = fingerprint(target);
    await expect(
      importMokunBackup({ configDir: target.configDir, archivePath: zip, mode: "replace" })
    ).rejects.toThrow(/does not match its checksum/);
    expect(fingerprint(target)).toEqual(before);
    expect(existsSync(undoDirFor(target.configDir))).toBe(false);
  });

  it("refuses a newer session database and a newer memory database", async () => {
    const source = await makeData("source", [["chat-one", "hello"]]);
    const target = await makeData("target", [["local", "keep"]]);
    const before = fingerprint(target);

    const newerChats = await exportTo(source);
    let peek = await scratch("mokun-safety-peek-");
    execFileSync("unzip", ["-oq", newerChats, "-d", peek]);
    const sessions = new DatabaseSync(path.join(peek, "sessions", "sessions.db"));
    sessions.exec("PRAGMA user_version = 99");
    sessions.close();
    execFileSync("zip", ["-q", newerChats, "sessions/sessions.db"], { cwd: peek });
    rewriteAsVersion1(peek, newerChats);
    await expect(
      importMokunBackup({ configDir: target.configDir, archivePath: newerChats, mode: "replace" })
    ).rejects.toThrow(/chats in this backup come from a newer Mokun/);

    const newerMemory = await exportTo(source);
    peek = await scratch("mokun-safety-peek-");
    execFileSync("unzip", ["-oq", newerMemory, "-d", peek]);
    const memory = new DatabaseSync(path.join(peek, "memories.db"));
    memory.exec("ALTER TABLE memories ADD COLUMN future_column TEXT");
    memory.close();
    execFileSync("zip", ["-q", newerMemory, "memories.db"], { cwd: peek });
    rewriteAsVersion1(peek, newerMemory);
    await expect(
      importMokunBackup({ configDir: target.configDir, archivePath: newerMemory, mode: "replace" })
    ).rejects.toThrow(/memories in this backup come from a newer Mokun/);

    expect(fingerprint(target)).toEqual(before);
  });

  it("refuses a backup format newer than this build", async () => {
    const source = await makeData("source", [["chat-one", "hello"]]);
    const zip = await exportTo(source);
    const peek = await scratch("mokun-safety-peek-");
    execFileSync("unzip", ["-oq", zip, "-d", peek]);
    const manifest = JSON.parse(readFileSync(path.join(peek, "mokun-backup.json"), "utf8"));
    writeFileSync(
      path.join(peek, "mokun-backup.json"),
      JSON.stringify({ ...manifest, schemaVersion: 9 })
    );
    execFileSync("zip", ["-q", zip, "mokun-backup.json"], { cwd: peek });
    const target = await makeData("target", []);
    await expect(
      importMokunBackup({ configDir: target.configDir, archivePath: zip, mode: "merge" })
    ).rejects.toThrow(/newer Mokun/);
  });

  it("restores a version 1 backup from an older chat database", async () => {
    const source = await makeData("source", [["chat-one", "from the old backup"]]);
    const zip = await exportTo(source);
    const peek = await scratch("mokun-safety-peek-");
    execFileSync("unzip", ["-oq", zip, "-d", peek]);
    const old = new DatabaseSync(path.join(peek, "sessions", "sessions.db"));
    old.exec(
      "ALTER TABLE sessions RENAME COLUMN branch_name TO git_branch; PRAGMA user_version = 1;"
    );
    old.close();
    execFileSync("zip", ["-q", zip, "sessions/sessions.db"], { cwd: peek });
    rewriteAsVersion1(peek, zip);

    const target = await makeData("target", []);
    const result = await importMokunBackup({
      configDir: target.configDir,
      archivePath: zip,
      mode: "merge"
    });
    expect(result.importedSessions).toBe(1);
    const db = new DatabaseSync(path.join(target.configDir, "sessions", "sessions.db"), {
      readOnly: true
    });
    expect(JSON.stringify(db.prepare("SELECT message_json FROM messages").all())).toContain(
      "from the old backup"
    );
    db.close();
  });
});

describe("all-or-nothing restore", () => {
  async function prepare(): Promise<{ target: DataDir; zip: string; before: unknown }> {
    const source = await makeData(
      "source",
      [
        ["chat-one", "from the backup"],
        ["shared", "backup copy"]
      ],
      {
        "notes/a.txt": "backup note",
        "notes/b.txt": "backup b"
      }
    );
    const zip = await exportTo(source, PASSWORD);
    const target = await makeData(
      "target",
      [
        ["shared", "local copy"],
        ["local", "mine"]
      ],
      {
        "notes/a.txt": "local note"
      }
    );
    return { target, zip, before: fingerprint(target) };
  }

  async function stepsOf(): Promise<string[]> {
    const { target, zip } = await prepare();
    const steps: string[] = [];
    await importMokunBackup({
      configDir: target.configDir,
      archivePath: zip,
      mode: "replace",
      password: PASSWORD,
      onStep: (step) => {
        steps.push(step);
      }
    });
    return steps;
  }

  it("leaves the old data intact when the process dies between any two steps", async () => {
    const steps = await stepsOf();
    expect(steps.length).toBeGreaterThan(8);
    for (let kill = 1; kill < steps.length; kill += 1) {
      const { target, zip, before } = await prepare();
      let seen = 0;
      await expect(
        importMokunBackup({
          configDir: target.configDir,
          archivePath: zip,
          mode: "replace",
          password: PASSWORD,
          onStep: () => {
            seen += 1;
            if (seen === kill) throw new RestoreInterrupted(`killed after step ${kill}`);
          }
        })
      ).rejects.toBeInstanceOf(RestoreInterrupted);
      // The next start finds the journal and puts everything back.
      expect(await recoverInterruptedRestore(target.configDir), `kill ${kill}`).toBe(true);
      expect(fingerprint(target), `kill ${kill} (${steps[kill - 1]})`).toEqual(before);
      expect(existsSync(undoDirFor(target.configDir))).toBe(false);
    }
  }, 240_000);

  it("rolls back on an ordinary failure and keeps a finished restore undoable", async () => {
    const { target, zip, before } = await prepare();
    let seen = 0;
    await expect(
      importMokunBackup({
        configDir: target.configDir,
        archivePath: zip,
        mode: "replace",
        password: PASSWORD,
        onStep: () => {
          seen += 1;
          if (seen === 6) throw new Error("disk full");
        }
      })
    ).rejects.toThrow("disk full");
    expect(fingerprint(target)).toEqual(before);

    await importMokunBackup({
      configDir: target.configDir,
      archivePath: zip,
      mode: "replace",
      password: PASSWORD
    });
    expect(fingerprint(target)).not.toEqual(before);
    await undoMokunRestore(target.configDir);
    expect(fingerprint(target)).toEqual(before);
  }, 60_000);
});

describe("backup IPC", () => {
  it("answers a protected archive with a code the client can act on and never echoes the password", async () => {
    const source = await makeData("source", [["chat-one", "hello"]]);
    const zip = await exportTo(source, PASSWORD);
    const target = await scratch("mokun-safety-empty-");
    const deps = { configDir: target } as never;
    const ask = async (password?: string): Promise<Record<string, unknown>> => {
      const outcome = await handleBackupAction({ deps }, "importMokunBackup", {
        archivePath: zip,
        mode: "merge",
        ...(password ? { password } : {})
      });
      return ("result" in outcome ? outcome.result : {}) as Record<string, unknown>;
    };

    expect(await ask()).toMatchObject({ success: false, errorCode: "password_required" });
    const wrong = await ask("wrong password!");
    expect(wrong).toMatchObject({ success: false, errorCode: "wrong_password" });
    expect(JSON.stringify(wrong)).not.toContain("wrong password!");
    expect(await ask(PASSWORD)).toMatchObject({ success: true, importedSessions: 1 });
  });
});
