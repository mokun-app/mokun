/**
 * The view of one terminal tab: it puts the tab's screen on the page and takes it
 * off again. The screen and its shell belong to the tab (`terminal-shell.ts`).
 */

import type { JSX } from "react";
import { useEffect, useRef } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { useUiPlatform } from "../../ui/ui-platform.js";
import { paletteFor, type ThemeMode, radii } from "../../ui/theme/tokens.js";
import { TerminalSelectionButton } from "./TerminalSelectionButton.js";
import type { TerminalShell } from "./terminal-shell.js";

export interface TerminalSessionProps {
  mode: ThemeMode;
  /** Hidden tabs stay mounted; their shell keeps streaming either way. */
  visible: boolean;
  shell: TerminalShell;
  /** The project the window serves now; where "New shell" goes when the tab's runtime is gone. */
  project: string | null;
  /** Hands selected text to the chat; absent where there is none to take it. */
  onAddToChat?: ((file: File) => void) | undefined;
}

export function TerminalSession({
  mode,
  visible,
  shell,
  project,
  onAddToChat
}: TerminalSessionProps): JSX.Element {
  const palette = paletteFor(mode);
  const hostRef = useRef<HTMLDivElement | null>(null);
  // Read when the terminal is created; capabilities resolve before a tab opens.
  const uiPlatform = useUiPlatform();
  const createdWith = useRef({ mode, platform: uiPlatform });
  createdWith.current = { mode, platform: uiPlatform };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    shell.mount(host, createdWith.current);
    return () => shell.unmount();
  }, [shell]);

  useEffect(() => shell.setTheme(mode), [shell, mode]);

  // Fit to the drawer whenever it resizes or the tab becomes visible; a
  // hidden tab has no size to fit to.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !visible) return;
    const fitNow = (): void => shell.fit();
    fitNow();
    shell.focus();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fitNow);
    observer.observe(host);
    return () => observer.disconnect();
  }, [shell, visible]);

  return (
    <div
      role="tabpanel"
      hidden={!visible}
      style={{
        display: visible ? "flex" : "none",
        flexDirection: "column",
        flex: 1,
        minHeight: 0,
        position: "relative",
        padding: "6px 0 0 10px"
      }}
    >
      <div
        ref={hostRef}
        aria-label={uiText("inspector.terminal.output")}
        style={{ flex: 1, minHeight: 0, overflow: "hidden" }}
      />
      {onAddToChat ? (
        <TerminalSelectionButton mode={mode} shell={shell} hostRef={hostRef} onAdd={onAddToChat} />
      ) : null}
      {shell.phase === "ended" ? (
        <button
          type="button"
          className="cx-press"
          onClick={() => shell.newShell(project)}
          style={{
            position: "absolute",
            insetBlockEnd: 12,
            insetInlineEnd: 16,
            padding: "4px 10px",
            borderRadius: radii.segment,
            border: "none",
            color: palette.accent,
            background: palette.chromeRaised
          }}
        >
          {uiText("inspector.terminal.newShell")}
        </button>
      ) : null}
    </div>
  );
}
