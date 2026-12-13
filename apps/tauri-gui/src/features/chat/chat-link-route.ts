/**
 * Where an http(s) link of the chat opens: in the browser pane when it is a
 * page of one of this chat's dev servers (the runtime's `browserPaneDevOrigins`
 * decides), else in the user's own browser. A failed ask never blocks a link.
 */

import { isSafeExternalUrl } from "../../ui/markdown/safe-link-policy.js";

export type ChatLinkRoute = "pane" | "external";

export async function routeChatLink(
  url: string,
  isDevOrigin: (url: string) => Promise<boolean>
): Promise<ChatLinkRoute> {
  if (!isSafeExternalUrl(url)) return "external";
  try {
    return (await isDevOrigin(url.trim())) ? "pane" : "external";
  } catch {
    return "external";
  }
}
