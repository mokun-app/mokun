/** Where the composer would be in a chat imported from another assistant: read-only, with the way on. */

import type { JSX, ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, radii, sizeStyle, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

export interface ImportedChatPort {
  /** The assistant the chat came from, as the user knows it ("ChatGPT"). */
  appName: string;
  /** Starts a new chat in the same project. */
  onContinue: () => void;
}

export function ImportedChatBar({
  mode,
  chat
}: {
  mode: ThemeMode;
  chat: ImportedChatPort;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="note"
      data-role="imported-chat-bar"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        margin: "8px 16px 16px",
        padding: "12px 16px",
        borderRadius: radii.card,
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      <span style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
        {uiText("importAssistants.imported.banner", { app: chat.appName })}
      </span>
      <Button mode={mode} variant="primary" onClick={chat.onContinue}>
        {uiText("importAssistants.imported.continue")}
      </Button>
    </div>
  );
}

/**
 * The composer's place: the composer itself (kept mounted for its draft, hidden while the
 * talk stage runs), or the read-only bar of an imported chat in its stead.
 */
export function ComposerSlot({
  mode,
  hidden,
  importedChat,
  children
}: {
  mode: ThemeMode;
  hidden: boolean;
  importedChat: ImportedChatPort | null | undefined;
  children: ReactNode;
}): JSX.Element {
  return (
    <>
      {importedChat ? <ImportedChatBar mode={mode} chat={importedChat} /> : null}
      <div style={hidden || importedChat ? { display: "none" } : undefined}>{children}</div>
    </>
  );
}
