/**
 * `mokun/chat-folder` — the chat's own folder and what it kept in the project.
 * The one storage fact that differs between two chats of a project, so it is
 * never part of the baseline: a server that resumes only at stored states
 * (sliding-window and recurrent models) would read the whole head again for
 * every new chat.
 *
 * The folder is physical (`chat-session-layout.ts`): the paths named here work
 * verbatim in workspace tools and the shell alike.
 */

import type { AmbientInputStore } from "../ambient-inputs.js";
import { defineContextSource } from "../source.js";
import { UNAVAILABLE } from "../types.js";

export const MOKUN_CHAT_FOLDER_KEY = "mokun/chat-folder";

export interface ChatFolderFacts {
  /** The chat session root — where tools work unless a working folder is attached. */
  root: string;
  /** What this chat kept in the project library: the chat path it used (`artifacts/…`) and the file's absolute place now. */
  keptFiles: ReadonlyArray<{ from: string; abs: string }>;
}

const MAX_LISTED_ENTRIES = 20; // @provenance cap

export function renderChatFolder(value: ChatFolderFacts): string {
  return [
    `[CHAT FOLDER] ${value.root} — this chat's own folder, where tools work unless a working folder is attached. ` +
      "artifacts/ holds this chat's deliverables; uploads/ holds the files the user attached in this chat.",
    ...(value.keptFiles.length > 0
      ? [
          "Kept in the project by this chat (it moved there; the path this chat used still leads to it):",
          ...value.keptFiles
            .slice(0, MAX_LISTED_ENTRIES)
            .map((file) => `- ${file.from} → ${file.abs}`)
        ]
      : [])
  ].join("\n");
}

/** The whole block again (it is small), plus the kept files that are gone since the last one. */
function renderChatFolderUpdate(previous: ChatFolderFacts, current: ChatFolderFacts): string {
  const kept = new Set(current.keptFiles.map((file) => file.from));
  const gone = previous.keptFiles.filter((file) => !kept.has(file.from));
  return [
    renderChatFolder(current),
    ...(gone.length > 0
      ? [
          `No longer kept in the project: ${gone
            .slice(0, MAX_LISTED_ENTRIES)
            .map((file) => file.from)
            .join(", ")}`
        ]
      : [])
  ].join("\n");
}

export function createChatFolderContextSource(store: AmbientInputStore) {
  return defineContextSource<ChatFolderFacts>({
    key: MOKUN_CHAT_FOLDER_KEY,
    placement: "chat",
    load: () => store.get().chatFolder ?? UNAVAILABLE,
    renderBaseline: renderChatFolder,
    renderUpdate: renderChatFolderUpdate
  });
}
