/**
 * What the page asks of the browser's own UI, drawn over the page area —
 * Swift `BrowserPanePromptOverlay` parity: a small card for a dialog, a
 * passkey request or a file chooser, an anchored list for a dropdown. The
 * runtime owns the request (`browserPane.prompt`); this only asks the user.
 * Events stop here: nothing reaches the page underneath.
 */

import { TextField } from "../../ui/primitives/TextField.js";
import { useEffect, useRef, useState, type JSX } from "react";
import type { BrowserPagePrompt } from "../../domain/browser-page-prompt.js";
import type { FittedImage } from "../../domain/browser-pane.js";
import { Button } from "../../ui/primitives/Button.js";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import { MODAL_BACKDROP } from "../../ui/primitives/Dialog.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { BrowserSelectList } from "./BrowserSelectList.js";
import { BrowserAuthPrompt } from "./BrowserAuthPrompt.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserPromptAnswer {
  accept: boolean;
  username?: string;
  password?: string;
  value?: string;
  index?: number;
}

export interface BrowserPromptOverlayProps {
  mode: ThemeMode;
  prompt: BrowserPagePrompt;
  fitted: FittedImage;
  viewport: { width: number; height: number };
  /** The pane can import sign-ins from the user's browser. */
  canImportSignIns: boolean;
  onAnswer: (answer: BrowserPromptAnswer) => void;
  /** File chooser: the native picker answers the prompt. */
  onChooseFiles: () => void;
  onImportSignIns: () => void;
  onOpenExternally: (() => void) | undefined;
}

function cardCopy(prompt: BrowserPagePrompt): { title: string; body: string; glyph: string } {
  switch (prompt.kind) {
    case "passkey":
      return prompt.operation === "create"
        ? {
            glyph: "key",
            title: uiText("browser.prompt.passkeyCreateTitle"),
            body: uiText("browser.prompt.passkeyCreateBody")
          }
        : {
            glyph: "key",
            title: uiText("browser.prompt.passkeySignInTitle"),
            body: uiText("browser.prompt.passkeySignInBody")
          };
    case "file":
      return {
        glyph: "upload-simple",
        title: prompt.multiple
          ? uiText("browser.prompt.chooseFilesTitle")
          : uiText("browser.prompt.chooseFileTitle"),
        body: prompt.accept ? uiText("browser.prompt.accepts", { types: prompt.accept }) : ""
      };
    case "dialog":
      return prompt.dialog === "beforeunload"
        ? {
            glyph: "sign-out",
            title: uiText("browser.prompt.leaveTitle"),
            body: uiText("browser.prompt.leaveBody")
          }
        : { glyph: "chat-circle", title: uiText("browser.prompt.pageSays"), body: prompt.message };
    case "auth":
      return { glyph: "lock", title: uiText("browser.auth.title"), body: "" };
    default:
      return { glyph: "globe", title: "", body: "" };
  }
}

export function BrowserPromptOverlay({
  mode,
  prompt,
  fitted,
  viewport,
  canImportSignIns,
  onAnswer,
  onChooseFiles,
  onImportSignIns,
  onOpenExternally
}: BrowserPromptOverlayProps): JSX.Element {
  const palette = paletteFor(mode);
  const [text, setText] = useState(prompt.kind === "dialog" ? prompt.defaultValue : "");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cancel = (): void => onAnswer({ accept: false });

  useEffect(() => {
    const root = rootRef.current;
    const field = root?.querySelector<HTMLInputElement>("input");
    (field ?? root?.querySelector<HTMLButtonElement>("button[data-default]"))?.focus();
  }, [prompt.id]);

  const stop = {
    onMouseDown: (event: { stopPropagation: () => void }) => event.stopPropagation(),
    onMouseMove: (event: { stopPropagation: () => void }) => event.stopPropagation(),
    onWheel: (event: { stopPropagation: () => void }) => event.stopPropagation(),
    onKeyDown: (event: { key: string; stopPropagation: () => void }) => {
      event.stopPropagation();
      if (event.key === "Escape") cancel();
    }
  };

  if (prompt.kind === "select") {
    return (
      <BrowserSelectList
        mode={mode}
        prompt={prompt}
        fitted={fitted}
        viewport={viewport}
        rootRef={rootRef}
        stop={stop}
        onAnswer={onAnswer}
        onCancel={cancel}
      />
    );
  }

  const copy = cardCopy(prompt);
  const isPromptDialog = prompt.kind === "dialog" && prompt.dialog === "prompt";
  return (
    <div
      ref={rootRef}
      {...stop}
      role="dialog"
      aria-label={copy.title}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: layers.raised,
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        padding: "24px 16px",
        ...MODAL_BACKDROP
      }}
    >
      <div
        style={{
          width: "min(420px, 100%)",
          boxSizing: "border-box",
          padding: 16,
          borderRadius: radii.card,
          background: palette.panelBackground,
          border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
          boxShadow: `0 18px 40px ${withAlpha(palette.shadowInk, 0.18)}`,
          display: "flex",
          flexDirection: "column",
          gap: 10
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <IconTile mode={mode} glyph={copy.glyph} />
          <div style={{ minWidth: 0 }}>
            <div style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>{copy.title}</div>
            <div style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{prompt.site}</div>
          </div>
        </div>
        {prompt.kind === "auth" ? (
          <BrowserAuthPrompt
            mode={mode}
            site={prompt.site}
            realm={prompt.realm}
            onSubmit={(credentials) => onAnswer({ accept: true, ...credentials })}
            onCancel={cancel}
          />
        ) : null}
        {copy.body ? (
          <p
            data-selectable=""
            style={{
              margin: 0,
              maxHeight: 160,
              overflowY: "auto",
              whiteSpace: "pre-wrap",
              ...sizeStyle("body"),
              color: palette.ink
            }}
          >
            {copy.body}
          </p>
        ) : null}
        {isPromptDialog ? (
          <TextField
            mode={mode}
            aria-label={uiText("browser.prompt.answer")}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onAnswer({ accept: true, value: text });
            }}
          />
        ) : null}
        <div style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
          {prompt.kind === "auth" ? null : prompt.kind === "dialog" ? (
            <>
              {prompt.dialog !== "alert" ? (
                <Button mode={mode} variant="secondary" onClick={cancel}>
                  {uiText("browser.prompt.cancel")}
                </Button>
              ) : null}
              <Button
                mode={mode}
                variant="primary"
                data-default=""
                onClick={() =>
                  onAnswer({ accept: true, ...(isPromptDialog ? { value: text } : {}) })
                }
              >
                {prompt.dialog === "beforeunload"
                  ? uiText("browser.prompt.leave")
                  : uiText("browser.prompt.ok")}
              </Button>
            </>
          ) : prompt.kind === "passkey" ? (
            <>
              {canImportSignIns && prompt.operation === "sign_in" ? (
                <Button
                  mode={mode}
                  variant="secondary"
                  onClick={() => {
                    cancel();
                    onImportSignIns();
                  }}
                >
                  {uiText("browser.prompt.importSignIn")}
                </Button>
              ) : null}
              {onOpenExternally ? (
                <Button
                  mode={mode}
                  variant="secondary"
                  onClick={() => {
                    cancel();
                    onOpenExternally();
                  }}
                >
                  {uiText("browser.prompt.openInBrowser")}
                </Button>
              ) : null}
              <Button mode={mode} variant="primary" data-default="" onClick={cancel}>
                {uiText("browser.prompt.ok")}
              </Button>
            </>
          ) : (
            <>
              <Button mode={mode} variant="secondary" onClick={cancel}>
                {uiText("browser.prompt.cancel")}
              </Button>
              <Button mode={mode} variant="primary" data-default="" onClick={onChooseFiles}>
                {prompt.kind === "file" && prompt.multiple
                  ? uiText("browser.prompt.chooseFiles")
                  : uiText("browser.prompt.chooseFile")}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
