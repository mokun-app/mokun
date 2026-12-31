/**
 * The slash commands the user ran last, kept in Mokun's own config folder and shared by
 * every chat: the command list opens with them. Ids only, never what was typed after one.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

const RECENT_COMMANDS_FILE = "recent-commands.json";

/**
 * Ids kept: more than the list shows, because a surface or a project offers only some of them.
 * @provenance cap
 */
const RECENT_COMMANDS_MAX = 20;

export interface RecentCommandsStore {
  /** Newest first. */
  list(): string[];
  note(id: string): void;
}

export function createRecentCommandsStore(configDir: string): RecentCommandsStore {
  const file = path.join(configDir, RECENT_COMMANDS_FILE);
  const list = (): string[] => {
    if (!existsSync(file)) return [];
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
      const ids: unknown = isRecord(parsed) ? parsed.ids : undefined;
      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
    } catch (error) {
      noteSuppressedError("recent-commands.list", error, "probe");
      return [];
    }
  };
  return {
    list,
    note: (id) => {
      const ids = [id, ...list().filter((known) => known !== id)].slice(0, RECENT_COMMANDS_MAX);
      try {
        writeFileAtomic(file, `${JSON.stringify({ version: 1, ids })}\n`, { durable: false });
      } catch (error) {
        noteSuppressedError("recent-commands.note", error, "best-effort");
      }
    }
  };
}
