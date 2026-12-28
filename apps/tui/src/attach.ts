/** Files and pictures that go with a message, from a path, a drop or the clipboard. */

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getNativeClipboard } from "@earendil-works/pi-tui";

import type { App } from "./app.js";
import { original } from "./runtime/sanitize.js";
import { isRecord, str } from "./commands/values.js";

const PICTURE = /\.(png|jpe?g|gif|webp|heic|tiff?|bmp)$/i;
const PASTE = /^\u001b\[200~([\s\S]*)\u001b\[201~$/;

async function attach(app: App, params: Record<string, unknown>): Promise<void> {
  const result = original(await app.call("attach", params));
  if (!isRecord(result) || typeof result.id !== "string") throw new Error("Could not add the file");
  app.draft.files.push({ id: result.id, filename: str(result.filename, "file") });
  app.refresh();
}

/** A path as a shell, a file manager or a drop spells it. */
function plainPath(text: string, folder: string): string {
  const bare = text.trim().replace(/^(['"])([\s\S]*)\1$/, "$2");
  if (bare.startsWith("file://")) return fileURLToPath(bare);
  const unescaped = process.platform === "win32" ? bare : bare.replace(/\\(.)/g, "$1");
  return path.resolve(folder, unescaped.replace(/^~(?=[\\/])/, os.homedir()));
}

export function attachPath(app: App, text: string): Promise<void> {
  const file = plainPath(text, app.folder);
  if (!existsSync(file)) throw new Error(`There is no file ${file}`);
  return attach(app, { path: file });
}

/** The picture a terminal pastes as a path when one is dropped on it; null for any other paste. */
export function droppedPicture(data: string, folder: string): string | null {
  const text = PASTE.exec(data)?.[1]?.trim() ?? "";
  if (!text || text.includes("\n") || !PICTURE.test(text.replace(/['"]$/, ""))) return null;
  try {
    const file = plainPath(text, folder);
    return existsSync(file) ? file : null;
  } catch {
    return null; // A file address of another machine.
  }
}

/** The clipboard's files or picture become attachments, its text goes into the prompt. */
export async function pasteClipboard(app: App): Promise<void> {
  const clipboard = getNativeClipboard();
  const files = await clipboard?.getFilePaths?.();
  if (files?.length) {
    for (const file of files) await attach(app, { path: file });
    return;
  }
  const picture = await clipboard?.getImage();
  if (picture) {
    const data = Buffer.from(picture).toString("base64");
    return attach(app, { data, filename: `clipboard-${app.draft.files.length + 1}.png` });
  }
  const text = await clipboard?.getText();
  if (text) app.prompt?.insertTextAtCursor(text);
  else app.say(clipboard ? "The clipboard is empty" : "The clipboard cannot be read here");
}

export function showAttachments(app: App, argument: string): void {
  if (argument.trim()) return app.attempt(() => attachPath(app, argument), "Added");
  const add = () =>
    app.ask("Add a file", ["Path of the file"], (value) =>
      app.attempt(() => attachPath(app, value), "Added")
    );
  if (!app.draft.files.length) return add();
  app.list({
    title: "Files with this message",
    enter: "remove",
    items: [
      ...app.draft.files.map((file) => ({
        label: file.filename,
        run: () => {
          app.closeAll();
          app.draft.files = app.draft.files.filter((entry) => entry !== file);
          app.attempt(() => app.call("detach", { id: file.id }), "Removed");
        }
      })),
      { label: "Add another…", run: add }
    ]
  });
}
