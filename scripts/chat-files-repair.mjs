#!/usr/bin/env node
/**
 * One-time repair of chat session folders after the removed "legacy
 * deliverable migration" swept project-level `artifacts/` into whichever new
 * chat opened next (chat-session-layout.ts replaced it).
 *
 * Dry run by default — prints the plan and changes nothing.
 *   node scripts/chat-files-repair.mjs [--config-dir <dir>] [--apply] [--prune-orphans]
 *
 *   --apply          move each artifact folder back into the chat whose
 *                    transcript references it, and delete EMPTY folders of
 *                    deleted chats
 *   --prune-orphans  with --apply: also delete non-empty folders of deleted
 *                    chats after the restore (a deleted chat's files go with it)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const pruneOrphans = args.includes("--prune-orphans");
const configIndex = args.indexOf("--config-dir");
const configDir =
  configIndex >= 0
    ? path.resolve(args[configIndex + 1])
    : path.join(os.homedir(), "Library", "Application Support", "mokun");

const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ARTIFACT_REF = /(?:^|[\s"'`(\[/])(artifacts\/[^\s"'`)\]<>]+)/g;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function filesUnder(dir) {
  const out = [];
  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.push(full);
    }
  };
  walk(dir);
  return out;
}

function artifactFolders(messagesText) {
  const folders = new Set();
  for (const match of messagesText.matchAll(ARTIFACT_REF)) {
    const parts = match[1].replace(/\\\\/g, "/").split("/");
    if (parts.length >= 2 && parts[1]) folders.add(`artifacts/${parts[1]}`);
  }
  return folders;
}

/** The per-session JSON archive (import source / export copies). */
function addArchiveSessions(sessions, dir) {
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!name.endsWith(".json")) continue;
    const raw = readJson(path.join(dir, name));
    const data = raw && typeof raw === "object" && "data" in raw ? raw.data : raw;
    if (!data?.id) continue;
    sessions.set(data.id, {
      projectRoot: data.workspaceRoot ? path.resolve(data.workspaceRoot) : null,
      folders: artifactFolders(JSON.stringify(data.messages ?? []))
    });
  }
}

/**
 * The session database is the store: a chat that only lives there has no JSON
 * file, and without it here its folders would look orphaned (and pruned).
 */
function addDatabaseSessions(sessions, dbFile) {
  if (!fs.existsSync(dbFile)) return;
  let db;
  try {
    db = new DatabaseSync(dbFile, { readOnly: true });
    const rows = db.prepare("SELECT id, workspace_root FROM sessions").all();
    const messagesOf = db.prepare(
      "SELECT message_json FROM messages WHERE session_id = ? ORDER BY seq"
    );
    for (const row of rows) {
      const text = `[${messagesOf
        .all(row.id)
        .map((message) => message.message_json)
        .join(",")}]`;
      sessions.set(row.id, {
        projectRoot: row.workspace_root ? path.resolve(row.workspace_root) : null,
        folders: artifactFolders(text)
      });
    }
  } catch (error) {
    // An unreadable store would make every chat look deleted: stop, change nothing.
    console.error(`Cannot read ${dbFile}: ${error.message}`);
    process.exit(1);
  } finally {
    db?.close();
  }
}

/** Session id → { projectRoot, folders (artifact folders its transcript names) }. */
function loadSessions() {
  const sessions = new Map();
  const dir = path.join(configDir, "sessions");
  addArchiveSessions(sessions, dir);
  addDatabaseSessions(sessions, path.join(dir, "sessions.db"));
  return sessions;
}

function projectRoots() {
  const roots = [path.join(configDir, "Chat Workspace")];
  const projects = path.join(configDir, "Chat Projects", "Projects");
  if (fs.existsSync(projects)) {
    for (const name of fs.readdirSync(projects)) roots.push(path.join(projects, name));
  }
  return roots.filter((root) => fs.existsSync(root));
}

const sessions = loadSessions();
const moves = [];
const orphanReport = [];
const emptyOrphans = [];

for (const projectRoot of projectRoots()) {
  const chatsDir = path.join(projectRoot, "chats");
  const folders = fs.existsSync(chatsDir)
    ? fs.readdirSync(chatsDir).filter((name) => SESSION_ID.test(name))
    : [];
  const orphans = folders.filter((sid) => !sessions.has(sid));
  // Sources a swept folder may sit in: deleted chats and the legacy project root.
  const sources = [
    ...orphans.map((sid) => ({ label: `chats/${sid}`, root: path.join(chatsDir, sid) })),
    { label: "(project root)", root: projectRoot }
  ];
  for (const [sid, session] of sessions) {
    if (session.projectRoot !== path.resolve(projectRoot)) continue;
    for (const folder of session.folders) {
      const target = path.join(chatsDir, sid, folder);
      if (fs.existsSync(target)) continue;
      const source = sources.find((candidate) => fs.existsSync(path.join(candidate.root, folder)));
      if (source)
        moves.push({
          from: path.join(source.root, folder),
          to: target,
          sid,
          label: source.label,
          folder
        });
    }
  }
  for (const sid of orphans) {
    const root = path.join(chatsDir, sid);
    const files = filesUnder(root);
    if (files.length === 0) emptyOrphans.push(root);
    else orphanReport.push({ root, files: files.length });
  }
}

// One move per source folder: the first chat that references it wins.
const seen = new Set();
const plan = moves.filter((move) => (seen.has(move.from) ? false : seen.add(move.from)));

console.log(`Config dir: ${configDir}`);
console.log(`\nRestore ${plan.length} artifact folder(s) into the chats that reference them:`);
for (const move of plan)
  console.log(`  ${move.label}/${move.folder}  →  chats/${move.sid}/${move.folder}`);
console.log(`\nFolders of deleted chats with files: ${orphanReport.length}`);
for (const orphan of orphanReport) console.log(`  ${orphan.root}  (${orphan.files} file(s))`);
console.log(`Empty folders of deleted / never-used chats: ${emptyOrphans.length}`);

if (!apply) {
  console.log(
    "\nDry run — nothing changed. Re-run with --apply (and --prune-orphans to delete deleted chats' files)."
  );
  process.exit(0);
}

for (const move of plan) {
  fs.mkdirSync(path.dirname(move.to), { recursive: true });
  fs.renameSync(move.from, move.to);
}
for (const root of emptyOrphans) fs.rmSync(root, { recursive: true, force: true });
if (pruneOrphans) {
  for (const orphan of orphanReport) fs.rmSync(orphan.root, { recursive: true, force: true });
}
console.log(
  `\nApplied: ${plan.length} restored, ${emptyOrphans.length} empty folder(s) removed` +
    (pruneOrphans ? `, ${orphanReport.length} deleted chat folder(s) removed.` : ".")
);
