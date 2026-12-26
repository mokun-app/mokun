/**
 * Pages a chat moved into the project library (Keep) and library pages no chat
 * accounts for, as preview candidates: what `chat-artifact-previews.ts` lists
 * beside the pages still under a chat's `artifacts/`. The chat's own record
 * (`chat-kept.ts` `listKeptFiles`, the one reader) names its kept units; a page
 * keeps the ref the chat knew, so every preview, comment and export route
 * resolves it through `resolveChatFileRef`.
 */

import fs from "node:fs";
import path from "node:path";

import { isUntouchedStarterCopy } from "../design/design-starter-copy-check.js";
import { type Lineage } from "../tools/artifact/artifact-lineage.js";
import { readEntryLineages } from "../tools/artifact/artifact-lineage-entries.js";
import { promotionUnit, walkFiles } from "./chat-files.js";
import { listKeptFiles } from "../workspace/chat-kept.js";
import {
  CHAT_ARTIFACTS_DIR,
  CHAT_LIBRARY_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import { isValidSessionId } from "../workspace/session-id.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** One page file a preview unit is built from. */
export interface PreviewPageFile {
  abs: string;
  /** A chat ref (`artifacts/…`) or a library ref (`library/<entry>/…`). */
  ref: string;
  unit: string;
  stat: fs.Stats;
}

const PREVIEWABLE = /\.html?$/i;
const DEPENDENCY_DIR = "node_modules";

function previewable(abs: string, ref: string): boolean {
  return PREVIEWABLE.test(ref) && !isUntouchedStarterCopy(abs);
}

/** The pages of the units chat `sessionRoot` kept and still finds in the library, under the refs it knew. */
export function keptPreviewPages(sessionRoot: string): PreviewPageFile[] {
  const found: PreviewPageFile[] = [];
  for (const { from, abs } of listKeptFiles(sessionRoot)) {
    if (!from.startsWith(`${CHAT_ARTIFACTS_DIR}/`)) continue;
    try {
      if (from.endsWith("/")) {
        walkFiles(
          abs,
          from.slice(0, -1),
          (page, ref, stat) => {
            if (previewable(page, ref))
              found.push({ abs: page, ref, unit: promotionUnit(ref) ?? ref, stat });
          },
          (ref) => ref.split("/").includes(DEPENDENCY_DIR)
        );
      } else if (previewable(abs, from)) {
        found.push({ abs, ref: from, unit: from, stat: fs.statSync(abs) });
      }
    } catch (error) {
      noteSuppressedError("chat-artifact-previews-kept.kept", error, "probe");
    }
  }
  return found;
}

/** The chat a library entry is attributed to: its keeper or source while that chat's folder exists, else `fallback`; null for an older copy of a unit its chat still holds (the chat lists that unit). */
function entryOwner(
  projectRoot: string,
  lineage: Lineage | undefined,
  fallback: string | undefined
): string | null {
  const source = lineage?.source;
  const chat =
    source?.kind === "chat" && source.sessionId && isValidSessionId(source.sessionId)
      ? source.sessionId
      : null;
  if (chat && fs.existsSync(chatSessionRoot(projectRoot, chat))) {
    const unit = !lineage?.kept && source?.ref ? source.ref.split("/") : null;
    const held = unit && fs.existsSync(path.join(chatSessionRoot(projectRoot, chat), ...unit));
    return held ? null : chat;
  }
  return fallback && isValidSessionId(fallback) ? fallback : null;
}

/**
 * Library pages that no listed chat unit accounts for (`listed`: absolute
 * paths already in a listing), by the chat they are attributed to (`fallback`
 * for an entry no existing chat made).
 */
export function libraryPreviewPages(
  projectRoot: string,
  listed: ReadonlySet<string>,
  fallback: string | undefined
): Map<string, PreviewPageFile[]> {
  const byOwner = new Map<string, PreviewPageFile[]>();
  const libraryRoot = chatProjectLibraryRoot(path.resolve(projectRoot));
  let tops: fs.Dirent[];
  try {
    tops = fs.readdirSync(libraryRoot, { withFileTypes: true });
  } catch (error) {
    noteSuppressedError("chat-artifact-previews-kept.library", error, "probe");
    return byOwner;
  }
  for (const top of tops) {
    if (!top.isDirectory() || top.name.startsWith(".")) continue;
    const entryDir = path.join(libraryRoot, top.name);
    const own = readEntryLineages(entryDir).find((entry) => entry.root === "")?.lineage;
    const owner = entryOwner(projectRoot, own, fallback);
    if (!owner) continue;
    walkFiles(
      entryDir,
      `${CHAT_LIBRARY_DIR}/${top.name}`,
      (abs, ref, stat) => {
        if (listed.has(abs) || !previewable(abs, ref)) return;
        const pages = byOwner.get(owner) ?? [];
        pages.push({ abs, ref, unit: `${CHAT_LIBRARY_DIR}/${top.name}`, stat });
        byOwner.set(owner, pages);
      },
      (ref) => ref.split("/").includes(DEPENDENCY_DIR)
    );
  }
  return byOwner;
}
