/**
 * Bundle entry: boots the editor on a whiteboard HTML page. The same file is
 * the standalone board (any browser), Mokun's Mac canvas (webview with the
 * `mokunWhiteboardHost` channel), and an inert-looking preview inside Mokun's
 * artifact viewers (read-only).
 */

import { readWhiteboardDocument, WHITEBOARD_DATA_ID } from "../whiteboard/whiteboard-document.js";
import { mountWhiteboardEditor } from "./editor.js";
import type { EditorTheme, WhiteboardHost } from "./host.js";
import { MacHost, macChannel } from "./host-mac.js";
import { fileBoardKey, PreviewHost, StandaloneHost } from "./host-standalone.js";

type BootWindow = Window & {
  mokunArtifactPreview?: boolean;
  mokunWhiteboardTheme?: EditorTheme;
  mokunWhiteboardRevision?: string;
  mokunWhiteboardHostFocus?: () => void;
  mokunWhiteboardHostFlush?: () => Promise<void>;
};

function boot(): void {
  const node = document.getElementById(WHITEBOARD_DATA_ID);
  if (!node) return;
  const data =
    readWhiteboardDocument(document.documentElement.outerHTML) ??
    (() => {
      try {
        return readWhiteboardDocument(
          `<script id="${WHITEBOARD_DATA_ID}">${node.textContent ?? ""}</script>`
        );
      } catch {
        return null;
      }
    })();
  if (!data) return;
  const win = window as BootWindow;
  const channel = macChannel();
  let host: WhiteboardHost;
  let spec = data.spec;
  let readOnly = false;
  if (channel) {
    host = new MacHost(channel);
  } else if (win.mokunArtifactPreview) {
    host = new PreviewHost();
    readOnly = true;
  } else {
    const standalone = new StandaloneHost(
      data.boardId ?? fileBoardKey(location.pathname),
      data.spec
    );
    spec = standalone.restore();
    void standalone.resumeLinkedFile();
    host = standalone;
  }
  // The static board stays in the file for script-free viewers; the live
  // editor replaces it on screen.
  document.querySelector("[data-mokun-board]")?.remove();
  document.documentElement.style.cssText = "height:100%;overflow:hidden";
  document.body.style.cssText = "margin:0;height:100%;overflow:hidden";
  const container = document.createElement("div");
  container.style.cssText = "position:fixed;inset:0";
  document.body.append(container);
  const editor = mountWhiteboardEditor(container, {
    spec,
    revision: win.mokunWhiteboardRevision ?? data.revision,
    host,
    readOnly,
    ...(win.mokunWhiteboardTheme ? { theme: win.mokunWhiteboardTheme } : {})
  });
  editor.focus();
  // The Mac host takes the keys back for the board when a page that covered it goes away,
  // and has it save before the web view is taken down.
  if (channel) {
    win.mokunWhiteboardHostFocus = () => editor.focus();
    win.mokunWhiteboardHostFlush = () => editor.flush();
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
