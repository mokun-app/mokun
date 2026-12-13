/**
 * An http(s) link of an answer. A plain click goes to the chat's link route
 * (`browser-step-host.tsx`: a page of the chat's own dev server opens in the
 * browser pane, any other link in the user's browser); modified clicks and a
 * missing host keep the anchor's own behavior.
 */

import type { JSX, MouseEvent, ReactNode } from "react";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { useBrowserStepHost } from "./browser-step-host.js";

export function MarkdownWebLink({
  mode,
  href,
  children
}: {
  mode: ThemeMode;
  href: string;
  children: ReactNode;
}): JSX.Element {
  const host = useBrowserStepHost();
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (!host || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    host.openLink(href);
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
        textUnderlineOffset: "0.12em"
      }}
    >
      {children}
    </a>
  );
}
