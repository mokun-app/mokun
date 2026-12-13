/**
 * Which projects of the Chat sidebar's tree are open — a viewer's convenience
 * remembered across launches (Swift `ChatProjectTreeDisclosure`). Browser
 * storage holds only this; an unreadable value is "all closed".
 */

import { defaultStorage, readJson, writeJson, type StorageLike } from "./storage.js";

const EXPANDED_KEY = "mokun.chatProjectExpanded";
/** The Code tab's tree: its folders, by path. */
export const CODE_EXPANDED_KEY = "mokun.codeProjectExpanded";

export function readExpandedChatProjects(
  storage: StorageLike | null = defaultStorage(),
  key: string = EXPANDED_KEY
): ReadonlySet<string> {
  const value = readJson<unknown>(storage, key);
  return new Set(
    Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string" && id !== "")
      : []
  );
}

export function persistExpandedChatProjects(
  expanded: ReadonlySet<string>,
  storage: StorageLike | null = defaultStorage(),
  key: string = EXPANDED_KEY
): void {
  writeJson(storage, key, [...expanded].sort());
}
