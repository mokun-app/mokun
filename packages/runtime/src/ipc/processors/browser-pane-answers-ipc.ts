/**
 * What the user hands the browser pane: sign-ins from their own browsers and the answer to a
 * page's prompt, chosen files included.
 */

import { statSync } from "node:fs";
import path from "node:path";
import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import { summarizeBrowserCookieSource } from "../../tools/browser-pane/cookie-import/browser-cookie-sources.js";
import { BrowserCookieImportError } from "../../tools/browser-pane/cookie-import/browser-cookie-types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export function finiteNumber(value: unknown): number | undefined {
  const parsed =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/**
 * Sign-ins from the user's own browsers (`browserPaneCookies`). Answers carry
 * browser / profile names, sites and counts — never a cookie value.
 */
export async function userCookies(
  host: BrowserPaneHost,
  input: Record<string, unknown>
): Promise<unknown> {
  const jar = host.cookies;
  if (!jar) return { success: false, error: "This chat's browser keeps no sign-ins." };
  try {
    switch (input.action) {
      case "sources":
        await jar.whenReady();
        return {
          success: true,
          sources: jar.importer.sources().map(summarizeBrowserCookieSource),
          status: jar.status()
        };
      case "scan": {
        const sourceId = typeof input.sourceId === "string" ? input.sourceId : "";
        const scan = await jar.importer.scan(sourceId);
        return { success: true, ...scan };
      }
      case "import": {
        const token = typeof input.token === "string" ? input.token : "";
        const imported = await jar.importCookies(
          token,
          stringList(input.sites),
          input.persist === true
        );
        return { success: true, imported, status: jar.status() };
      }
      case "dismiss":
        await jar.dismissOffer();
        return { success: true };
      case "clear":
        await jar.clear();
        return { success: true, status: jar.status() };
      default:
        return { success: false, error: "unknown cookie action" };
    }
  } catch (error) {
    if (!(error instanceof BrowserCookieImportError)) throw error;
    return { success: false, code: error.code, error: error.message };
  }
}

/** Files for a file chooser: absolute paths of existing regular files, else null. */
function chosenFiles(value: unknown): string[] | null {
  const files = stringList(value);
  if (files.length !== (Array.isArray(value) ? value.length : 0)) return null;
  for (const file of files) {
    if (!path.isAbsolute(file)) return null;
    try {
      if (!statSync(file).isFile()) return null;
    } catch (error) {
      noteSuppressedError("browser-pane-answers-ipc.browser-prompt-file", error, "probe");
      return null;
    }
  }
  return files;
}

/** The user's answer to the page prompt the pane shows (`browserPanePrompt`). */
export async function userPromptAnswer(
  host: BrowserPaneHost,
  input: Record<string, unknown>
): Promise<unknown> {
  const id = typeof input.id === "string" ? input.id : "";
  if (!id) return { success: false, error: "id is required" };
  const accept = input.accept === true;
  const files = input.files === undefined ? [] : chosenFiles(input.files);
  if (files === null) return { success: false, error: "Only existing files can be uploaded." };
  const index = finiteNumber(input.index);
  const result = await host.answerPrompt(id, {
    accept,
    ...(typeof input.value === "string" ? { value: input.value } : {}),
    ...(index !== undefined ? { index: Math.trunc(index) } : {}),
    ...(files.length > 0 ? { files } : {}),
    ...(typeof input.username === "string" ? { username: input.username } : {}),
    ...(typeof input.password === "string" ? { password: input.password } : {})
  });
  return result.ok ? { success: true } : { success: false, error: result.error };
}
