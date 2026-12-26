/** The chat project's instructions from its manifest, and the cut the prompt carries. */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CHAT_PROJECT_MANIFEST, chatProjectRootOf } from "../workspace/chat-session-layout.js";
import { neutralizeControlMarkers } from "../utils/control-marker-neutralizer.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { truncate } from "../utils/text-utils.js";
import { safeMtime } from "./project-instruction-read.js";

/**
 * How much of the chat project instructions every request carries. A longer
 * text shows this much and says how to read the rest, so a long rule book does
 * not weigh on each turn.
 * @provenance cap
 */
const CHAT_INSTRUCTIONS_PROMPT_CHARS = 8_192;

export interface ChatManifestInstructions {
  id: string;
  instructions: string;
  filePath: string;
  mtime: number;
}

/** Characters of the chat project's current instructions (0 when none). */
export function chatProjectInstructionsLength(workspaceRoot: string): number {
  return readChatManifestInstructions(workspaceRoot)?.instructions.length ?? 0;
}

export function readChatManifestInstructions(
  workspaceRoot: string
): ChatManifestInstructions | undefined {
  // A chat session folder reads its project's manifest (chat-session-layout).
  const filePath = path.join(chatProjectRootOf(workspaceRoot), CHAT_PROJECT_MANIFEST);
  if (!existsSync(filePath)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8")) as {
      id?: unknown;
      instructions?: unknown;
    };
    return {
      id: typeof parsed.id === "string" ? parsed.id.trim() : "",
      instructions: typeof parsed.instructions === "string" ? parsed.instructions.trim() : "",
      filePath,
      mtime: safeMtime(filePath)
    };
  } catch (error) {
    noteSuppressedError("chat-project-instructions.readChatManifestInstructions", error, "probe");
    return undefined;
  }
}

/** The chat project instructions as the prompt carries them: whole, or their start with the way to the rest. */
export function chatInstructionsForPrompt(rawText: string): string {
  const text = neutralizeControlMarkers(rawText);
  if (text.length <= CHAT_INSTRUCTIONS_PROMPT_CHARS) return text;
  const head = truncate(text, CHAT_INSTRUCTIONS_PROMPT_CHARS, "");
  const rest = text.length - head.length;
  return `${head}\n\n[… ${rest} more characters of these instructions are not shown here. They apply too: call list_project_documents to read the instructions in full before you rely on a rule you cannot see above.]`;
}
