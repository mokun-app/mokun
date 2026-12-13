/**
 * The header's left side: back / forward, Reload (Stop while the page loads),
 * the address field, the zoom chip while the page is not at 100 %, and — only
 * while a page is open — the mode switch (operate / pick element / mark area)
 * and the device menu.
 */

import type { JSX, RefObject } from "react";
import type { LaunchpadServerView } from "../../domain/browser-launchpad.js";
import type { BrowserPaneView } from "../../domain/browser-pane.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { BrowserAddressField } from "./BrowserAddressField.js";
import { BrowserDeviceMenu } from "./BrowserDeviceMenu.js";
import type { BrowserNavigateParams, BrowserPanePort } from "./browser-pane-port.js";

export interface BrowserNavRowProps {
  mode: Parameters<typeof ToolbarButton>[0]["mode"];
  pane: BrowserPaneView | null;
  port: Pick<BrowserPanePort, "suggest" | "stopLoading">;
  addressRef: RefObject<HTMLInputElement | null>;
  draft: string;
  onDraft: (value: string) => void;
  onEditing: (editing: boolean) => void;
  navigate: (params: BrowserNavigateParams) => void;
  onError: (reason: string) => void;
  picking: boolean;
  areaPicking: boolean;
  onPicking: (next: boolean) => void;
  onAreaPicking: (next: boolean) => void;
  onResetZoom: () => void;
  onResetEmulation: () => void;
  /** Opens "Before / after"; the chip shows only while the runtime keeps a before. */
  onCompareBefore: () => void;
  /** Servers of this chat, for the address field's badge. */
  servers: readonly LaunchpadServerView[];
}

/** `14:02` in the UI's formatting language. */
function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString(formatLocale, { hour: "2-digit", minute: "2-digit" });
}

type PageMode = "operate" | "element" | "area";

export function BrowserNavRow({
  mode,
  pane,
  port,
  addressRef,
  draft,
  onDraft,
  onEditing,
  navigate,
  onError,
  picking,
  areaPicking,
  onPicking,
  onAreaPicking,
  onResetZoom,
  onResetEmulation,
  onCompareBefore,
  servers
}: BrowserNavRowProps): JSX.Element {
  const pageMode: PageMode = picking ? "element" : areaPicking ? "area" : "operate";
  const chooseMode = (next: PageMode): void => {
    if (next === pageMode) return;
    if (next === "element") onPicking(true);
    else if (next === "area") onAreaPicking(true);
    else if (picking) onPicking(false);
    else onAreaPicking(false);
  };
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 2,
        flex: 1,
        minWidth: 0
      }}
    >
      <ToolbarButton
        mode={mode}
        label={uiText("browser.pane.back")}
        glyph="caret-left"
        disabled={!pane?.canGoBack}
        onClick={() => navigate({ action: "back" })}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("browser.pane.forward")}
        glyph="arrow-right"
        disabled={!pane?.canGoForward}
        onClick={() => navigate({ action: "forward" })}
      />
      {pane?.loading ? (
        <ToolbarButton
          mode={mode}
          label={uiText("browser.chrome.stop")}
          glyph="x"
          onClick={() =>
            void port.stopLoading().then((reply) => !reply.ok && onError(reply.reason))
          }
        />
      ) : (
        <ToolbarButton
          mode={mode}
          {...uiAction("page.reload")}
          disabled={!pane}
          onClick={() => navigate({ action: "reload" })}
        />
      )}
      <BrowserAddressField
        mode={mode}
        inputRef={addressRef}
        value={draft}
        pageUrl={pane?.url ?? ""}
        onChange={onDraft}
        onEditing={onEditing}
        onSubmit={(url) => navigate({ url })}
        suggest={port.suggest}
        servers={servers}
      />
      {pane && pane.zoom !== 1 ? (
        <ToolbarButton
          mode={mode}
          label={uiText("browser.chrome.zoomReset")}
          glyph="magnifying-glass"
          text={uiText("browser.chrome.zoomValue", { percent: Math.round(pane.zoom * 100) })}
          onClick={onResetZoom}
        />
      ) : null}
      {pane?.baseline ? (
        <ToolbarButton
          mode={mode}
          label={uiText("browser.beforeAfter.menu")}
          glyph="columns"
          text={uiText("browser.beforeAfter.chip", { time: clockTime(pane.baseline.at) })}
          onClick={onCompareBefore}
        />
      ) : null}
      {pane ? (
        <>
          <SegmentedControl<PageMode>
            mode={mode}
            label={uiText("browser.pane.mode")}
            value={pageMode}
            onChange={chooseMode}
            segments={[
              {
                value: "operate",
                label: uiAction("design.mode.operate").label,
                glyph: "hand-palm"
              },
              { value: "element", label: uiAction("element.select").label, glyph: "cursor-click" },
              { value: "area", label: uiText("browser.chrome.pickArea"), glyph: "grid-corners" }
            ]}
          />
          {pane.emulation ? (
            <BrowserDeviceMenu mode={mode} emulation={pane.emulation} onReset={onResetEmulation} />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
