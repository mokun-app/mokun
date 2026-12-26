/** Where the agent's messages go, and the one boot per shown page. */

import { DesignPreviewAgent } from "./agent.js";
import { DESIGN_PREVIEW_AGENT_CHANNEL, type DesignPreviewAgentMessage } from "./protocol.js";

interface MessageChannel {
  postMessage(message: unknown): void;
}

type AgentWindow = Window & {
  webkit?: { messageHandlers?: Record<string, MessageChannel | undefined> };
  mokunDesignPreview?: { receive(message: unknown): void };
};

/**
 * Where agent messages go, or null when this frame is not the shown page:
 * the WebKit handler (Mac: the page is the web view's top frame), else the
 * parent frame (Tauri: the page is an iframe directly inside the app). Every
 * HTML document of a design view carries the agent — a page reached by a link
 * too — so a frame the page itself embeds must stay silent instead of
 * answering for the page.
 */
export function designPreviewSender(
  win: AgentWindow
): ((msg: DesignPreviewAgentMessage) => void) | null {
  const handler = win.webkit?.messageHandlers?.[DESIGN_PREVIEW_AGENT_CHANNEL];
  if (handler) return win.top === win ? (msg) => handler.postMessage(msg) : null;
  if (win.parent && win.parent !== win && win.parent === win.top) {
    return (msg) => win.parent.postMessage({ [DESIGN_PREVIEW_AGENT_CHANNEL]: msg }, "*");
  }
  return null;
}

/** Boot once per shown page; exposes `window.mokunDesignPreview.receive` for the Mac host. */
export function bootDesignPreviewAgent(win: AgentWindow): DesignPreviewAgent | null {
  if (win.mokunDesignPreview) return null;
  const send = designPreviewSender(win);
  if (!send) return null;
  const agent = new DesignPreviewAgent(win, send);
  Object.defineProperty(win, DESIGN_PREVIEW_AGENT_CHANNEL, {
    value: Object.freeze({ receive: (message: unknown) => agent.receive(message) }),
    configurable: false,
    writable: false
  });
  agent.start();
  return agent;
}
