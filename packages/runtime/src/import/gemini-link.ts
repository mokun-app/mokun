/** What both Gemini activity readers (JSON and HTML) share: the chat link and the turn they produce. */

import { noteSuppressedError } from "../utils/unknown-error.js";

const CHAT_PATH = /^\/(?:u\/\d+\/)?app\/([A-Za-z0-9_-]{6,64})\/?$/;

export function chatIdOfUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.hostname === "gemini.google.com" ? CHAT_PATH.exec(url.pathname)?.[1] : undefined;
  } catch (error) {
    noteSuppressedError("gemini-link.chatIdOfUrl", error, "probe");
    return undefined;
  }
}

/** One activity record: a prompt, its answer and the chats it links to. */
export interface Turn {
  time: number;
  title: string;
  html: string;
  files: number;
  images: number;
  ids: string[];
}
