/**
 * One terminal tab: xterm.js over the user's own login shell.
 *
 * The runtime keeps one interactive PTY shell per tab (`startInspectorShellTask`),
 * so `cd`, env and jobs persist and full-screen programs work. Output is raw
 * terminal bytes pulled by long poll (`readInspectorShellTask` with a wait: it
 * answers the moment the shell prints, an idle tab costs one request per wait);
 * keystrokes go back as raw input, coalesced and sent in order. The fit addon
 * sizes the PTY. Hidden tabs stay mounted so their shell keeps streaming;
 * unmounting (closing the tab) kills the shell.
 */

import type { JSX, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { uiText } from "../../i18n/ui-text.js";
import { useUiPlatform } from "../../ui/ui-platform.js";
import { fontStacks, paletteFor, type ThemeMode, radii } from "../../ui/theme/tokens.js";
import { xtermTheme } from "./terminal-theme.js";
import type { TerminalTaskApi } from "./TerminalPanel.js";
import { attachShell, fitNowIfVisible, type ShellEnd } from "./terminal-shell-link.js";
import {
  terminalClipboardKey,
  terminalRightClick,
  terminalSkipsShell,
  type TerminalClipboardAction
} from "./terminal-keys.js";

/** Copies the selection (and clears it), or pastes the clipboard as typed input. */
function runClipboardAction(term: Terminal, action: TerminalClipboardAction): void {
  if (action === "copy") {
    const text = term.getSelection();
    if (text.length === 0) return;
    void navigator.clipboard?.writeText(text).then(() => term.clearSelection());
    return;
  }
  void navigator.clipboard?.readText().then((text) => {
    if (text.length > 0) term.paste(text);
  });
}

/**
 * Lines xterm keeps above the screen.
 * @provenance design
 */
const SCROLLBACK_LINES = 5_000;
/**
 * The drawer's mono size, `MokunType.monoCaption` on the Mac.
 * @provenance design
 */
const FONT_SIZE = 12;

interface ShellLifecycleInput {
  termRef: RefObject<Terminal | null>;
  hostRef: RefObject<HTMLDivElement | null>;
  fitRef: RefObject<FitAddon | null>;
  apiRef: RefObject<TerminalTaskApi>;
  connectionKey: string | null;
}

/**
 * The tab's shell: it starts once a connection is ready and after "new shell"; a new
 * connection key restarts only a tab whose start failed or whose shell was lost, never a
 * live one, and not one that exited on its own. Closing the tab ends it.
 */
function useShellLifecycle({
  termRef,
  hostRef,
  fitRef,
  apiRef,
  connectionKey
}: ShellLifecycleInput): { ended: ShellEnd | null; newShell: () => void } {
  const [ended, setEnded] = useState<ShellEnd | null>(null);
  const [generation, setGeneration] = useState(0);
  // The last ready connection: a new identity never replaces a live shell.
  const keyRef = useRef(connectionKey);
  if (connectionKey !== null) keyRef.current = connectionKey;
  const activeKey = keyRef.current;
  // The generation whose shell exited on its own; a new connection does not revive it.
  const exitedRef = useRef<number | null>(null);
  const aliveRef = useRef(false);
  const disposeRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const term = termRef.current;
    if (!term || activeKey === null || exitedRef.current === generation) return;
    if (aliveRef.current) return;
    disposeRef.current?.();
    aliveRef.current = true;
    setEnded(null);
    disposeRef.current = attachShell({
      term,
      host: hostRef.current,
      fit: fitRef.current,
      api: () => apiRef.current,
      onEnded: (end) => {
        aliveRef.current = false;
        if (!end.lost) exitedRef.current = generation;
        setEnded(end);
      }
    });
  }, [generation, activeKey, termRef, hostRef, fitRef, apiRef]);

  useEffect(
    () => () => {
      disposeRef.current?.();
      disposeRef.current = null;
      aliveRef.current = false;
    },
    []
  );

  return { ended, newShell: () => setGeneration((value) => value + 1) };
}

export interface TerminalSessionProps {
  mode: ThemeMode;
  /** Hidden tabs stay mounted so their shell keeps streaming. */
  visible: boolean;
  taskApi: TerminalTaskApi;
  /** Identity of the ready runtime connection; null while none is ready (no shell is started). */
  connectionKey: string | null;
}

export function TerminalSession({
  mode,
  visible,
  taskApi,
  connectionKey
}: TerminalSessionProps): JSX.Element {
  const palette = paletteFor(mode);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const apiRef = useRef(taskApi);
  apiRef.current = taskApi;
  // Read when the terminal is created and by its handlers; capabilities resolve before a tab opens.
  const uiPlatform = useUiPlatform();
  const platformRef = useRef(uiPlatform);
  platformRef.current = uiPlatform;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const platform = platformRef.current;
    const term = new Terminal({
      ...(platform === "windows" ? { windowsPty: { backend: "conpty" as const } } : {}),
      // Windows Terminal's right click is copy / paste, not "select the word".
      rightClickSelectsWord: false,
      fontFamily: fontStacks.mono,
      fontSize: FONT_SIZE,
      cursorBlink: true,
      scrollback: SCROLLBACK_LINES,
      theme: xtermTheme(mode)
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      // Not handled by xterm: the app's window shortcut handler toggles the panel.
      if (terminalSkipsShell(event, platformRef.current)) return false;
      const action = terminalClipboardKey(event, platformRef.current, term.hasSelection());
      if (action === null) return true;
      event.preventDefault();
      runClipboardAction(term, action);
      return false;
    });
    const onContextMenu = (event: MouseEvent): void => {
      if (platformRef.current !== "windows") return;
      event.preventDefault();
      runClipboardAction(term, terminalRightClick(term.hasSelection()));
    };
    host.addEventListener("contextmenu", onContextMenu);
    termRef.current = term;
    fitRef.current = fit;
    return () => {
      host.removeEventListener("contextmenu", onContextMenu);
      termRef.current = null;
      fitRef.current = null;
      term.dispose();
    };
    // The terminal is created once; the theme effect below follows `mode`.
  }, []);

  useEffect(() => {
    if (termRef.current) termRef.current.options.theme = xtermTheme(mode);
  }, [mode]);

  const { ended, newShell } = useShellLifecycle({
    termRef,
    hostRef,
    fitRef,
    apiRef,
    connectionKey
  });

  // Fit to the drawer whenever it resizes or the tab becomes visible; a
  // hidden tab has no size to fit to.
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !visible) return;
    const fitNow = (): void => fitNowIfVisible(host, fitRef.current);
    fitNow();
    termRef.current?.focus();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fitNow);
    observer.observe(host);
    return () => observer.disconnect();
  }, [visible]);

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
      {ended ? (
        <button
          type="button"
          className="cx-press"
          onClick={newShell}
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
