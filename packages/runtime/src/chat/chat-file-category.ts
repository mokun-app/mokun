/**
 * Which group of a chat's file list a `ChatFileEntry` belongs to, decided once
 * for every client: a file the chat kept in the project stays in the group it
 * came from, another chat's kept file is the project's.
 */

import { CHAT_SKILL_OUTPUT_DIR, CHAT_UPLOADS_DIR } from "../workspace/chat-session-layout.js";

export type ChatFileCategory = "created" | "skill" | "uploaded" | "library";

/** A session file's group, by the area its ref starts with. */
export function sessionFileCategory(ref: string): ChatFileCategory {
  const top = ref.split("/", 1)[0];
  if (top === CHAT_UPLOADS_DIR) return "uploaded";
  return top === CHAT_SKILL_OUTPUT_DIR ? "skill" : "created";
}

/** A library file's group; `keptFrom` is the ref it had in this chat. */
export function keptFileCategory(
  fromThisChat: boolean,
  keptFrom: string | undefined
): ChatFileCategory {
  if (!fromThisChat) return "library";
  return keptFrom && sessionFileCategory(keptFrom) === "skill" ? "skill" : "created";
}
