/**
 * The app's opener for file links in answers (`file:///…#L42`): routes the
 * URL with the pure `routeFileLink` and performs the result — workspace
 * editor (with line reveal), chat Canvas, or the native managed-path opener
 * (Rust re-validates the path). The callback is stable; it reads the latest
 * surface / roots / actions from a ref, so the markdown it is handed to never
 * re-renders because of it.
 */

import { useCallback, useRef } from "react";
import type { ChatFileRoots } from "../application/artifact-catalog.js";
import type { EditorLineReveal } from "../features/editor/editor-file-io.js";
import { routeFileLink } from "../features/chat/file-link-route.js";
import { openManagedPath } from "../infrastructure/tauri/desktop-bridge.js";

export interface FileLinkOpenerInput {
  surface: "chat" | "code";
  workspaceRoot: string | null;
  chatFileRoots: ChatFileRoots | null;
  openEditorFile: (relativePath: string, reveal?: EditorLineReveal) => void;
  openCanvas: (ref: string) => void;
}

export function useFileLinkOpener(input: FileLinkOpenerInput): (href: string) => void {
  const latest = useRef(input);
  latest.current = input;
  return useCallback((href: string) => {
    const { surface, workspaceRoot, chatFileRoots, openEditorFile, openCanvas } = latest.current;
    const route = routeFileLink(href, { surface, workspaceRoot, chatFileRoots });
    if (route === null) return;
    if (route.kind === "editor") openEditorFile(route.relativePath, route.reveal);
    else if (route.kind === "canvas") openCanvas(route.ref);
    else void openManagedPath(route.path).catch(() => undefined);
  }, []);
}
