/**
 * The per-chat folder for images a tool produced outside the workspace (an
 * MCP image block, a downloaded image URL): `<config dir>/generated-images/
 * <sanitized session id>/`. The shell sandbox already lets a command read this
 * folder (`sandbox/cache-paths.ts`), and a path in it is a valid vision
 * and rail image.
 */

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { mokunConfigDir } from "../utils/config-dir.js";

export const CHAT_GENERATED_IMAGES_FOLDER = "generated-images";

/** The chat's folder under `configDir`; deleting or purging the chat removes it (`agent/session/project-deletion.ts`). */
export function chatGeneratedImagesDirIn(configDir: string, sessionId: string | undefined): string {
  const base = path.join(configDir, CHAT_GENERATED_IMAGES_FOLDER);
  const id = sessionId?.trim();
  return id ? path.join(base, id.replace(/[^A-Za-z0-9_-]/g, "-")) : base;
}

export function chatGeneratedImagesDir(sessionId: string | undefined): string {
  return chatGeneratedImagesDirIn(mokunConfigDir(), sessionId);
}

/** Write `bytes` into the chat's folder; the name follows the content, so the same image lands once. */
export async function writeChatGeneratedImage(
  sessionId: string | undefined,
  bytes: Buffer,
  extension: string
): Promise<string> {
  const dir = chatGeneratedImagesDir(sessionId);
  await mkdir(dir, { recursive: true });
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  const filePath = path.join(dir, `image-${digest}.${extension}`);
  await writeFile(filePath, bytes, { mode: 0o600 });
  return filePath;
}
