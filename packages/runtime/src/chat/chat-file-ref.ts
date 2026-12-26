/**
 * Chat file refs — the grammar clients and tools name a chat's files by.
 *
 * Ref grammar (relative, `/`-separated):
 *   artifacts/… | skill_output/… | uploads/…   → `<projectRoot>/chats/<sessionId>/…`
 *   library/…                                  → `<projectRoot>/library/…`
 *   any other path (`x/x.html`)                → `artifacts/x/x.html`, the artifact tools'
 *                                                own spelling (`resolveArtifactPath`), so a
 *                                                path a tool row shows opens as written
 * Absolute paths inside either root are accepted and reported as refs. A ref of
 * a file the chat kept in the project (`chat-kept.ts`) resolves to its library
 * place.
 */

import fs from "node:fs";
import path from "node:path";
import { isEscapingRelative } from "@mokun/core";

import {
  CHAT_ARTIFACTS_DIR,
  CHAT_LIBRARY_DIR,
  CHAT_SESSION_AREAS,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";
import { keptLocation } from "../workspace/chat-kept.js";
import { chatGeneratedImagesDir } from "../tools/chat-generated-images.js";

/**
 * Images a tool produced outside the workspace (`tools/chat-generated-images.ts`)
 * are listed and resolved as session files under this ref prefix, so every
 * client shows them with the chat's uploads and fetches them like any ref.
 */
export const GENERATED_IMAGES_REF = "uploads/generated-images";

export type ChatFileArea = "session" | "library";

export interface ChatFileRef {
  /** Relative ref (`artifacts/x/x.html`, `library/x/x.html`). */
  ref: string;
  abs: string;
  area: ChatFileArea;
}

function toPosix(value: string): string {
  return value.split(path.sep).join("/");
}

function insideOrEqual(root: string, candidate: string): string | null {
  const rel = path.relative(root, candidate);
  return isEscapingRelative(rel) ? null : rel;
}

/** Realpath containment for existing targets (a symlink must not escape its root). */
export function assertRealContainment(root: string, abs: string): void {
  if (!fs.existsSync(abs)) return;
  const realRoot = fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root);
  if (insideOrEqual(realRoot, fs.realpathSync(abs)) === null) {
    throw new Error("Chat file resolves outside its folder");
  }
}

/** Resolve a ref or absolute path to a chat session / project library file. Throws when it is neither. */
export function resolveChatFileRef(
  projectRoot: string,
  sessionId: string,
  requested: string
): ChatFileRef {
  const raw = requested.trim();
  if (!raw) throw new Error("path is required");
  const sessionRoot = chatSessionRoot(projectRoot, sessionId);
  const libraryRoot = chatProjectLibraryRoot(projectRoot);

  let area: ChatFileArea;
  let relInArea: string;
  if (path.isAbsolute(raw)) {
    const abs = path.resolve(raw);
    const inGenerated = insideOrEqual(chatGeneratedImagesDir(sessionId), abs);
    if (inGenerated) {
      const ref = `${GENERATED_IMAGES_REF}/${toPosix(inGenerated)}`;
      return { ref, abs, area: "session" };
    }
    const inSession = insideOrEqual(sessionRoot, abs);
    const inLibrary = insideOrEqual(libraryRoot, abs);
    if (inSession !== null && inSession !== "") {
      area = "session";
      relInArea = toPosix(inSession);
    } else if (inLibrary !== null) {
      area = "library";
      relInArea = toPosix(inLibrary);
    } else {
      throw new Error("Path is not a file of this chat or its project library");
    }
  } else {
    const segments = raw.replace(/\\/g, "/").replace(/^\.\//, "").split("/").filter(Boolean);
    if (segments.some((segment) => segment === "." || segment === "..")) {
      throw new Error("Path must not contain . or .. segments");
    }
    if (segments[0] === CHAT_LIBRARY_DIR) {
      area = "library";
      relInArea = segments.slice(1).join("/");
    } else {
      area = "session";
      const top = segments[0] ?? "";
      // A dot folder (`.mokun/`) and a route area (`@fs/`) are never an artifact's name.
      const named = (CHAT_SESSION_AREAS as readonly string[]).includes(top) || /^[.@]/.test(top);
      relInArea = named ? segments.join("/") : [CHAT_ARTIFACTS_DIR, ...segments].join("/");
    }
  }

  if (area === "session") {
    const top = relInArea.split("/")[0] ?? "";
    if (!(CHAT_SESSION_AREAS as readonly string[]).includes(top)) {
      throw new Error("Path must stay inside artifacts/, skill_output/, uploads/ or library/");
    }
    if (relInArea.startsWith(`${GENERATED_IMAGES_REF}/`)) {
      const name = relInArea.slice(GENERATED_IMAGES_REF.length + 1);
      const generatedRoot = chatGeneratedImagesDir(sessionId);
      const generated = path.join(generatedRoot, ...name.split("/"));
      if (
        !fs.existsSync(path.join(sessionRoot, ...relInArea.split("/"))) &&
        fs.existsSync(generated)
      ) {
        assertRealContainment(generatedRoot, generated);
        return { ref: relInArea, abs: generated, area };
      }
    }
    const kept = keptLocation(sessionRoot, relInArea);
    if (kept) {
      assertRealContainment(libraryRoot, kept.abs);
      return { ref: kept.ref, abs: kept.abs, area: "library" };
    }
    const abs = path.join(sessionRoot, ...relInArea.split("/"));
    assertRealContainment(sessionRoot, abs);
    return { ref: relInArea, abs, area };
  }
  const abs = relInArea ? path.join(libraryRoot, ...relInArea.split("/")) : libraryRoot;
  assertRealContainment(libraryRoot, abs);
  return { ref: relInArea ? `${CHAT_LIBRARY_DIR}/${relInArea}` : CHAT_LIBRARY_DIR, abs, area };
}

/**
 * A session's files can sit under more than one project root when two runtime
 * processes share it (Mac project runtime + companion on the shared Chat
 * Workspace). Resolve against each candidate (canonical first) and prefer the
 * root where the file exists.
 */
export function resolveChatFileAcrossRoots(
  projectRoots: readonly string[],
  sessionId: string,
  requested: string
): ChatFileRef & { projectRoot: string } {
  let first: (ChatFileRef & { projectRoot: string }) | null = null;
  let lastError: unknown = null;
  for (const projectRoot of projectRoots) {
    try {
      const ref = { ...resolveChatFileRef(projectRoot, sessionId, requested), projectRoot };
      if (fs.existsSync(ref.abs)) return ref;
      first ??= ref;
    } catch (error) {
      lastError = error;
    }
  }
  if (first) return first;
  throw lastError instanceof Error ? lastError : new Error("No chat project root for this session");
}

/** The path tools report for a chat file: `artifacts/…` in the session, absolute in the library. */
export function chatFileToolPath(file: ChatFileRef): string {
  return file.area === "session" ? file.ref : file.abs.split(path.sep).join("/");
}
