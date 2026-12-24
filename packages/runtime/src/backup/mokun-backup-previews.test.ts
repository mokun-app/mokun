import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { openSessionDbFile, sessionDbPathFor } from "../agent/session/session-db.js";
import { exportMokunBackup } from "./mokun-backup.js";

describe("chat previews in a redacted backup", () => {
  it("does not carry a secret the messages lose", async () => {
    const secret = `ghp_${"a1B2".repeat(9)}`;
    const sourceDir = await makeTempDir("mokun-preview-src-");
    const db = openSessionDbFile(sessionDbPathFor(path.join(sourceDir, "sessions")));
    db.prepare(
      `INSERT INTO sessions (id, title, created_at, updated_at, message_count, byte_size, rev,
         activity_hashes, record_json, preview)
       VALUES ('chat-1', 'Invented', 1, 1, 0, 0, 1, '[]', '{}', ?)`
    ).run(`the token is ${secret}`);
    db.close();
    const zip = path.join(await makeTempDir("mokun-preview-zip-"), "backup.zip");
    await exportMokunBackup({ configDir: sourceDir, destinationPath: zip });
    const extract = await makeTempDir("mokun-preview-peek-");
    execFileSync("unzip", ["-oq", zip, "-d", extract]);

    const file = path.join(extract, "sessions", "sessions.db");
    expect(readFileSync(file).includes(secret)).toBe(false);
  });
});
