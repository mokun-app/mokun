/**
 * Clickable file references in answers (`[\`src/app.ts:42\`](file:///…#L42)`
 * from the runtime's answer link plane). The app shell supplies the opener
 * through `FileLinkOpenerContext` (ChatView, from `MessageActionHandlers`);
 * it routes the URL (`file-link-route.ts`: editor / Canvas / native opener).
 * Without an opener — markdown outside the chat transcript — file links stay
 * plain text, as before.
 */

import { createContext, useContext, type JSX, type MouseEvent, type ReactNode } from "react";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { managedPathFromFileUrl } from "../../ui/markdown/safe-link-policy.js";

export type FileLinkOpener = (href: string) => void;

export const FileLinkOpenerContext = createContext<FileLinkOpener | null>(null);

export function useFileLinkOpener(): FileLinkOpener | null {
  return useContext(FileLinkOpenerContext);
}

export function FileLink({
  mode,
  href,
  onOpen,
  children
}: {
  mode: ThemeMode;
  href: string;
  onOpen: FileLinkOpener;
  children: ReactNode;
}): JSX.Element {
  // The webview must never navigate to a `file:` URL — every click is routed.
  const open = (event: MouseEvent): void => {
    event.preventDefault();
    onOpen(href);
  };
  return (
    <a
      href={href}
      data-role="file-link"
      title={managedPathFromFileUrl(href) ?? href}
      onClick={open}
      onAuxClick={(event) => event.preventDefault()}
      style={{
        color: paletteFor(mode).accent,
        textDecoration: "underline",
        textUnderlineOffset: "0.12em",
        cursor: "pointer"
      }}
    >
      {children}
    </a>
  );
}
