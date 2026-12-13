/**
 * Browser companion beside the chat: the conversation's persistent page the
 * agent drives and the user watches or takes over. Chrome mirrors the Canvas
 * pane (`ChatCanvasPane.tsx`): paper shell card, header with the globe tile,
 * then a navigation row — back / forward / reload (stop while loading), the
 * URL field (Enter navigates), a "…" menu with "Close browser" (ends the
 * page), full screen (Expand, like the Canvas — offered only while a split is
 * possible) and the pane's close button (hides the pane only). Below the
 * navigation row sits the tab strip (`BrowserTabStrip`). Escape leaves full
 * screen first, then hides the pane — never out of a field or the page itself.
 *
 * Sign-ins from the user's own browsers: the runtime offers the import once
 * (`cookieImport: "offer"`) — the dialog opens by itself while the pane is on
 * screen — and the "…" menu reaches it any time, beside "Sign out of all
 * websites" (`BrowserCookieImportDialog`, `browserPaneCookies`).
 *
 * The target button starts the element picker; the area button next to it marks a rectangle (`BrowserAreaSelect`) that is attached as a reference and an image: the runtime highlights the
 * element under the pointer, a click picks it and the runtime admits it as a
 * composer attachment, adopted as a chip through `onElementPicked`. Escape
 * cancels picking first.
 *
 * Geometry comes from the shell resolver (`companion: "browser"`). The pane
 * opens from the titlebar toggle, or when the agent opens a page while it is
 * hidden (`use-browser-reveal.ts`, the S4 exception).
 */

import { Divider } from "../../ui/primitives/Divider.js";
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from "react";
import {
  readBrowserPane,
  showsLaunchpad,
  type BrowserPaneUserInput
} from "../../domain/browser-pane.js";
import type { LaunchpadServerView } from "../../domain/browser-launchpad.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { BACK_CARD_PADDING, shellCardStyle } from "../shell/MainShell.js";
import type { BrowserPanePort } from "./browser-pane-port.js";
import { browserMenuEntries } from "./browser-menu-entries.js";
import { BrowserPaneDialogs } from "./BrowserPaneDialogs.js";
import { BrowserWorkflowsOverlays } from "./BrowserWorkflowsMenu.js";
import { BrowserFindBar } from "./BrowserFindBar.js";
import { BrowserNavRow } from "./BrowserNavRow.js";
import { BrowserLaunchpad } from "./BrowserLaunchpad.js";
import { useBrowserLaunchpad } from "./use-browser-launchpad.js";
import { BrowserPaneHeader } from "./BrowserPaneHeader.js";
import { useBrowserPicks } from "./use-browser-picks.js";
import { useBrowserPrompts } from "./use-browser-prompts.js";
import { devtoolsChordHandler, useBrowserShortcuts } from "./use-browser-shortcuts.js";
import { BrowserEmulationBar } from "./BrowserEmulationBar.js";
import { BrowserPageView } from "./BrowserPageView.js";
import { BrowserPageOverlay } from "./BrowserPageOverlay.js";
import { BrowserDevtoolsDrawer } from "./BrowserDevtoolsDrawer.js";
import { BrowserTabStrip } from "./BrowserTabStrip.js";
import { useCompanionEscape } from "../shell/use-companion-escape.js";
import { useBrowserFrames, useBrowserInput } from "./use-browser-frames.js";
import { useBrowserDrive } from "./use-browser-drive.js";
import { useBrowserCompareBefore } from "./use-browser-compare-before.js";
import { useBrowserWorkflows } from "./use-browser-workflows.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserPaneProps {
  mode: ThemeMode;
  /** Runtime `browserPane` scalar (decoded here); the frame poll's fresher state wins. */
  state: unknown;
  port: BrowserPanePort;
  /** The pane is on screen (resolver `showsCompanion`): drives the frame loop. */
  visible: boolean;
  /** Conversation the page belongs to — a switch restarts the loop. */
  sessionId: string | null;
  onClose: () => void;
  /** The browser fills the detail (shell `browserExpanded`). */
  expanded?: boolean;
  /** Chat + browser fit side by side — the only case full screen means anything. */
  allowsSplit?: boolean;
  onToggleExpanded?: (() => void) | undefined;
  /** A picked element or area (runtime `attach`-shaped result) for the composer. */
  onElementPicked?: (result: unknown) => { ok: true } | { ok: false; reason: string };
  /** Decides which keys belong to the app instead of the page. */
  platform?: DesktopPlatform;
}

const NO_SERVERS: readonly LaunchpadServerView[] = [];

export function BrowserPane({
  mode,
  state,
  port,
  visible,
  sessionId,
  onClose,
  expanded = false,
  allowsSplit = false,
  onToggleExpanded,
  onElementPicked,
  platform = "windows"
}: BrowserPaneProps): JSX.Element {
  const pageRef = useRef<HTMLDivElement | null>(null);
  const frames = useBrowserFrames(port, visible, sessionId, pageRef);
  const source = frames.state ?? state;
  const pane = useMemo(() => readBrowserPane(source), [source]);
  // The age of the agent's last action counts from when this state arrived.
  const receivedAt = useMemo(() => Date.now(), [pane]);
  const [draft, setDraft] = useState(pane?.url ?? "");
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [cookieDialog, setCookieDialog] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findSeq, setFindSeq] = useState(0);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [devtoolsOpen, setDevtoolsOpen] = useState(false);
  const addressRef = useRef<HTMLInputElement | null>(null);
  const paneRef = useRef<HTMLElement | null>(null);
  const launchpad = useBrowserLaunchpad(port, visible, showsLaunchpad(pane), sessionId);
  const compareBefore = useBrowserCompareBefore(mode, port, sessionId);
  const workflows = useBrowserWorkflows(port, visible, sessionId, setError);
  const moreRef = workflows.anchorRef;
  const prompts = useBrowserPrompts(port, pane?.prompt, setError);
  const agentControls = useBrowserDrive(port, setError);
  // The runtime's offer opens the dialog once per app run (its scalar may lag the answer).
  const cookieOfferShown = useRef(false);
  useEffect(() => {
    if (pane?.cookieImport !== "offer" || !visible || cookieOfferShown.current) return;
    cookieOfferShown.current = true;
    setCookieDialog(true);
  }, [pane?.cookieImport, visible]);

  // The field follows the page unless the user is typing in it.
  useEffect(() => {
    if (!editing) setDraft(pane?.url ?? "");
  }, [pane?.url, editing]);
  useEffect(() => {
    setFindOpen(false);
    setDownloadsOpen(false);
    setDevtoolsOpen(false);
  }, [sessionId]);

  const navigate = useCallback(
    (params: Parameters<BrowserPanePort["navigate"]>[0]): void => {
      setError(null);
      void port.navigate(params).then((reply) => {
        if (!reply.ok) setError(reply.reason);
      });
    },
    [port]
  );
  const send = useBrowserInput(port, visible, sessionId);
  const picks = useBrowserPicks(
    port,
    pane?.picking ?? false,
    sessionId,
    onElementPicked,
    setError,
    // The composer must be on screen to show the chip.
    () => {
      if (expanded) onToggleExpanded?.();
    }
  );
  const sendInput = (event: BrowserPaneUserInput): void => {
    // The shown frame still has the old size after a resize: its clicks would land elsewhere.
    if (frames.settling && event.kind !== "up") return;
    picks.route(event, send);
  };
  const zoom = pane?.zoom ?? 1;
  const setZoom = useCallback(
    (level: number): void => {
      void port.setZoom(level).then((reply) => {
        if (!reply.ok) setError(reply.reason);
      });
    },
    [port]
  );
  const openFind = useCallback((): void => {
    setFindOpen(true);
    setFindSeq((seq) => seq + 1);
  }, []);
  const toggleDevtools = useCallback((): void => setDevtoolsOpen((open) => !open), []);
  const onShortcut = useBrowserShortcuts({
    addressRef,
    zoom,
    navigate,
    openFind,
    setZoom,
    toggleDevtools
  });
  // Canvas parity: Escape leaves full screen first, then hides the pane (picking: cancels it).
  useCompanionEscape(
    paneRef,
    picks.picking || picks.areaPicking
      ? { expanded: false, onClose: () => void picks.cancel() }
      : { expanded, onToggleExpanded, onClose }
  );

  /** A blank tab; the address field takes focus for its URL. */
  const newTab = (): void => {
    navigate({ action: "newTab" });
    setDraft("");
    addressRef.current?.focus();
  };
  const url = pane?.url ?? "";
  const menuEntries = browserMenuEntries({
    hasPage: pane !== null,
    url,
    zoom,
    hasDownloads: (pane?.downloads.length ?? 0) > 0,
    hasBefore: Boolean(pane?.baseline),
    hasSignIns: Boolean(pane?.cookieImport),
    onNewTab: newTab,
    onFind: openFind,
    onWorkflows: workflows.toggleMenu,
    onCompareBefore: compareBefore.open,
    onToggleDownloads: () => setDownloadsOpen((open) => !open),
    onToggleDevtools: toggleDevtools,
    onZoomIn: () => onShortcut("zoomIn"),
    onZoomOut: () => onShortcut("zoomOut"),
    onZoomReset: () => setZoom(1),
    onOpenExternally: () => port.openExternally(url),
    onImportSignIns: () => setCookieDialog(true),
    onSignOut: () => setConfirmSignOut(true),
    onCloseBrowser: () => navigate({ action: "close" })
  });

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        minHeight: 0,
        minWidth: 0,
        boxSizing: "border-box",
        padding: BACK_CARD_PADDING
      }}
    >
      <aside
        ref={paneRef}
        aria-label={uiText("browser.pane.title")}
        data-browser-card=""
        onKeyDown={devtoolsChordHandler(toggleDevtools)}
        style={{ ...shellCardStyle(mode, "paper"), display: "flex", flexDirection: "column" }}
      >
        <BrowserPaneHeader
          mode={mode}
          error={pane?.certificate ? null : error}
          nav={
            <BrowserNavRow
              mode={mode}
              pane={pane}
              port={port}
              addressRef={addressRef}
              draft={draft}
              onDraft={setDraft}
              onEditing={setEditing}
              navigate={navigate}
              onError={setError}
              picking={picks.picking}
              areaPicking={picks.areaPicking}
              onPicking={picks.setPicking}
              onAreaPicking={picks.setAreaPicking}
              onResetZoom={() => setZoom(1)}
              onResetEmulation={() => navigate({ action: "resetEmulation" })}
              onCompareBefore={compareBefore.open}
              servers={launchpad.launchpad?.servers ?? NO_SERVERS}
            />
          }
          moreRef={moreRef}
          menuOpen={menuAt !== null}
          recording={workflows.recordingName !== null}
          onMenu={() => {
            const rect = moreRef.current?.getBoundingClientRect();
            setMenuAt(menuAt ? null : { x: rect?.left ?? 0, y: (rect?.bottom ?? 0) + 4 });
          }}
          expanded={expanded}
          allowsSplit={allowsSplit}
          onToggleExpanded={onToggleExpanded}
          onClose={onClose}
        />
        {findOpen ? (
          <BrowserFindBar
            mode={mode}
            port={port}
            focusSeq={findSeq}
            onClose={() => setFindOpen(false)}
          />
        ) : null}
        {pane && pane.tabs.length > 0 ? (
          <BrowserTabStrip
            mode={mode}
            tabs={pane.tabs}
            agentTabId={pane.agentTabId}
            onSelect={(tab) => {
              if (!tab.active) navigate({ action: "selectTab", tabId: tab.id });
            }}
            onClose={(tab) => navigate({ action: "closeTab", tabId: tab.id })}
            onNewTab={newTab}
          />
        ) : null}
        <Divider mode={mode} strength="section" />
        {pane?.emulation ? (
          <BrowserEmulationBar
            mode={mode}
            emulation={pane.emulation}
            onReset={() => navigate({ action: "resetEmulation" })}
          />
        ) : null}
        <BrowserPageView
          mode={mode}
          pane={pane}
          frame={frames.frame}
          pageRef={pageRef}
          picking={picks.picking}
          areaPicking={picks.areaPicking}
          onArea={picks.pickArea}
          platform={platform}
          onShortcut={onShortcut}
          onEscape={picks.cancel}
          receivedAt={receivedAt}
          devtoolsOpen={devtoolsOpen}
          agentControls={agentControls}
          startPage={
            <BrowserLaunchpad
              mode={mode}
              launchpad={launchpad.launchpad}
              starting={launchpad.starting}
              error={launchpad.error}
              platform={platform}
              onOpen={(openUrl) => navigate({ url: openUrl })}
              onStart={launchpad.start}
              onFocusAddress={() => addressRef.current?.focus()}
            />
          }
          onInput={sendInput}
          overlay={(geometry) => (
            <>
              {compareBefore.panel}
              {devtoolsOpen && pane ? (
                <BrowserDevtoolsDrawer
                  mode={mode}
                  port={port}
                  sessionId={sessionId}
                  tabId={pane.tabs.find((tab) => tab.active)?.id}
                  logRevision={pane.logRevision ?? 0}
                  onPickRow={picks.pickRow}
                  onClose={toggleDevtools}
                />
              ) : null}
              <BrowserPageOverlay
                mode={mode}
                pane={pane}
                prompt={prompts.prompt}
                geometry={geometry}
                onNavigate={navigate}
                onAnswerPrompt={prompts.answer}
                onChooseFiles={prompts.chooseFiles}
                onImportSignIns={() => setCookieDialog(true)}
                port={port}
                downloadsOpen={downloadsOpen}
                onOpenDownload={(path, reveal) =>
                  void port.openDownload(path, reveal).then((reply) => {
                    if (!reply.ok) setError(reply.reason);
                  })
                }
              />
            </>
          )}
        />
      </aside>
      {menuAt ? (
        <ContextMenu
          mode={mode}
          label={uiText("browser.pane.actions")}
          x={menuAt.x}
          y={menuAt.y}
          entries={menuEntries}
          anchorRef={moreRef}
          onClose={() => setMenuAt(null)}
        />
      ) : null}
      <BrowserWorkflowsOverlays mode={mode} workflows={workflows} />
      <BrowserPaneDialogs
        mode={mode}
        port={port}
        importOpen={cookieDialog}
        signOutOpen={confirmSignOut}
        hasPage={pane !== null}
        onImportClosed={() => setCookieDialog(false)}
        onSignOutDismissed={() => setConfirmSignOut(false)}
        reload={() => navigate({ action: "reload" })}
        onError={setError}
      />
    </div>
  );
}
