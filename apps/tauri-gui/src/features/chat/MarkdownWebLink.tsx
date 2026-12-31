/**
 * An http(s) link of rendered Markdown. A plain click goes to the chat's link
 * route (`browser-step-host.tsx`: a page of the chat's own dev server opens in
 * the browser pane, any other link in the user's browser); Markdown outside the
 * chat (update notes, editor preview) has no route and opens the user's browser,
 * since the webview itself opens nothing. Modified clicks stay the anchor's.
 */

import type { CSSProperties, JSX, MouseEvent, ReactNode } from "react";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { openExternalUrl } from "../../infrastructure/tauri/desktop-bridge.js";
import { isTauriRuntime } from "../../infrastructure/tauri/tauri-transport.js";
import { useBrowserStepHost } from "./browser-step-host.js";

export function MarkdownWebLink({
  mode,
  href,
  style,
  children
}: {
  mode: ThemeMode;
  href: string;
  /** For a link that is a whole line rather than words in prose. */
  style?: CSSProperties;
  children: ReactNode;
}): JSX.Element {
  const host = useBrowserStepHost();
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!host && !isTauriRuntime()) return;
    event.preventDefault();
    if (host) host.openLink(href);
    else void openExternalUrl(href).catch(() => undefined);
  };
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      onClick={onClick}
      style={{
        color: paletteFor(mode).accent,
        textDecoration: "underline",
        textUnderlineOffset: "0.12em",
        ...style
      }}
    >
      {children}
    </a>
  );
}
