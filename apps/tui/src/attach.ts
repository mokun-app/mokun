/** Files and pictures that go with a message, from a path, a drop or the clipboard. */

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getNativeClipboard } from "@earendil-works/pi-tui";

import type { App } from "./app.js";
import { original } from "./runtime/sanitize.js";
import { isRecord, str } from "./commands/values.js";
import type { DraftPicture } from "./ui/preview.js";

/** Pictures by ending; a type the preview can hand to a terminal has its name. */
const PICTURE_TYPES: Readonly<Record<string, string | null>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".heic": null,
  ".tif": null,
  ".tiff": null,
  ".bmp": null
};
/** Largest picture shown before it is sent; more would stall a slow terminal. @provenance cap */
const PREVIEW_MAX_BYTES = 4_000_000;
const PASTE = /^\u001b\[200~([\s\S]*)\u001b\[201~$/;

const pictureType = (file: string): string | null | undefined =>
  PICTURE_TYPES[path.extname(file).toLowerCase()];

async function attach(
  app: App,
  params: Record<string, unknown>,
  picture?: DraftPicture
): Promise<void> {
  const result = original(await app.call("attach", params));
  if (!isRecord(result) || typeof result.id !== "string") throw new Error("Could not add the file");
  const file = { id: result.id, filename: str(result.filename, "file") };
  app.draft.files.push(picture ? { ...file, picture } : file);
  app.refresh();
}

/** The picture to show before it is sent, when the file is one a terminal can take. */
function pictureOf(file: string): DraftPicture | undefined {
  const mime = pictureType(file);
  if (!mime || statSync(file).size > PREVIEW_MAX_BYTES) return undefined;
  return { bytes: readFileSync(file), mime };
}

const attachFile = (app: App, file: string): Promise<void> =>
  attach(app, { path: file }, pictureOf(file));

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
  return attachFile(app, file);
}

/** The words of a pasted line as a shell splits them, still quoted. */
const words = (text: string): string[] =>
  text.match(process.platform === "win32" ? /"[^"]*"|\S+/g : /"[^"]*"|'[^']*'|(?:\\.|[^\s\\])+/g) ??
  [];

/** The file a word names in full; a relative one is text that happens to be a path. */
function namedFile(word: string): string | null {
  try {
    const bare = word.trim().replace(/^['"]/, "");
    if (!bare.startsWith("file://") && !path.isAbsolute(bare)) return null;
    const file = plainPath(word, "");
    return statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
  } catch {
    return null; // A file address of another machine.
  }
}

/** The files a terminal pastes as paths when they are dropped on it; none for any other paste. */
export function droppedFiles(data: string): string[] {
  const text = PASTE.exec(data)?.[1]?.trim() ?? "";
  if (!text || text.includes("\n")) return [];
  const whole = namedFile(text);
  if (whole) return [whole];
  const files = words(text).map(namedFile);
  return files.every((file) => file !== null) ? files : [];
}

/** A dropped file of the project is named in the text, where the agent reads it; others go along. */
export async function takeDropped(app: App, files: readonly string[]): Promise<void> {
  for (const file of files) {
    const within = path.relative(app.folder, realpathSync(file));
    const inside = !within.startsWith("..") && !path.isAbsolute(within);
    if (inside && pictureType(file) === undefined) app.prompt?.insertTextAtCursor(`@${within} `);
    else await attachFile(app, file);
  }
}

/** The clipboard's files or picture become attachments, its text goes into the prompt. */
export async function pasteClipboard(app: App): Promise<void> {
  const clipboard = getNativeClipboard();
  const files = await clipboard?.getFilePaths?.();
  if (files?.length) {
    for (const file of files) await attachFile(app, file);
    return;
  }
  const picture = await clipboard?.getImage();
  if (picture) {
    const bytes = Buffer.from(picture);
    const filename = `clipboard-${app.draft.files.length + 1}.png`;
    return attach(app, { data: bytes.toString("base64"), filename }, { bytes, mime: "image/png" });
  }
  const text = await clipboard?.getText();
  if (text) app.prompt?.insertTextAtCursor(text);
  else app.say(clipboard ? "The clipboard is empty" : "The clipboard cannot be read here");
}

export function showAttachments(app: App, argument: string): void {
  if (argument.trim()) return app.attempt(() => attachPath(app, argument), "Added");
  const add = () => {
    app.ask("Add a file", ["Path of the file"], (value) =>
      app.attempt(() => attachPath(app, value), "Added")
    );
  };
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
