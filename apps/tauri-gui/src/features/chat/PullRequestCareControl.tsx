/**
 * "Look after it" beside the strip's split button: the switch for a chat that
 * keeps an eye on its pull request, and the box that sets it up. The box sits
 * above the strip, whose group is its positioning parent.
 */

import { useEffect, useRef, useState, type CSSProperties, type JSX } from "react";
import type {
  GitStripCareView,
  GitStripView,
  PullRequestCareOptions
} from "../../domain/git-strip.js";
import { uiText } from "../../i18n/ui-text.js";
import { useDismissable } from "../../ui/accessibility/use-dismissable.js";
import { Button } from "../../ui/primitives/Button.js";
import { PopoverPanel } from "../../ui/primitives/Popover.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsToggleRow } from "../settings/settings-controls.js";

/** Resolves to whether the runtime took it; a refusal is already on the notice line. */
export type SetPullRequestCare = (options: PullRequestCareOptions | null) => Promise<boolean>;

const DEFAULT_OPTIONS: PullRequestCareOptions = {
  fixChecks: true,
  answerComments: true,
  pushWithoutAsking: false
};

const TOGGLES = [
  ["fixChecks", "chat.git.fixChecks"],
  ["answerComments", "chat.git.answerComments"],
  ["pushWithoutAsking", "chat.git.pushWithoutAsking"]
] as const;

/** @provenance design Width of the setup box. */
const BOX_WIDTH = 300;

function troubleOf(care: GitStripCareView): string | undefined {
  if (care.stuckChecks.length > 0) {
    return uiText("chat.git.stuckChecks", { checks: care.stuckChecks.join(", ") });
  }
  return care.unreachable ? uiText("chat.git.unreachable") : undefined;
}

function CareActions({
  mode,
  on,
  pending,
  onCancel,
  onStart,
  onStop
}: {
  mode: ThemeMode;
  on: boolean;
  pending: boolean;
  onCancel: () => void;
  onStart: () => void;
  onStop: () => void;
}): JSX.Element {
  const button = { mode, size: "compact" } as const;
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
      {on ? (
        <Button {...button} variant="secondary" disabled={pending} onClick={onStop}>
          {uiText("chat.git.stopLookingAfter")}
        </Button>
      ) : (
        <>
          <Button {...button} variant="secondary" onClick={onCancel}>
            {uiText("chat.common.cancel")}
          </Button>
          <Button {...button} variant="primary" disabled={pending} onClick={onStart}>
            {uiText("chat.git.start")}
          </Button>
        </>
      )}
    </div>
  );
}

function CareBox({
  mode,
  number,
  care,
  onSet,
  onClose,
  anchorRef
}: {
  mode: ThemeMode;
  number: number;
  care: GitStripCareView | undefined;
  onSet: SetPullRequestCare;
  onClose: () => void;
  anchorRef: React.RefObject<HTMLButtonElement | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  const body = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(DEFAULT_OPTIONS);
  const [pending, setPending] = useState(false);
  useDismissable(body, { returnFocus: true });
  useEffect(() => {
    body.current?.querySelector("button")?.focus({ preventScroll: true });
  }, []);
  const shown: PullRequestCareOptions = care
    ? {
        fixChecks: care.fixChecks,
        answerComments: care.answerComments,
        pushWithoutAsking: care.pushWithoutAsking
      }
    : draft;
  const send = (options: PullRequestCareOptions | null, done?: () => void): void => {
    setPending(true);
    void onSet(options).then((ok) => {
      setPending(false);
      if (ok) done?.();
    });
  };
  const title = uiText("chat.git.lookAfterTitle", { number });
  return (
    <PopoverPanel
      mode={mode}
      label={title}
      width={BOX_WIDTH}
      onClose={onClose}
      anchorRef={anchorRef}
      style={{ right: 0, bottom: "calc(100% + 6px)", maxWidth: "100%" }}
    >
      <div ref={body} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <strong style={sizeStyle("body", "semibold")}>{title}</strong>
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {uiText("chat.git.lookAfterText")}
        </span>
        {TOGGLES.map(([key, label]) => (
          <SettingsToggleRow
            key={key}
            mode={mode}
            label={uiText(label)}
            checked={shown[key]}
            disabled={pending}
            onChange={(next) => {
              if (care) send({ ...shown, [key]: next });
              else setDraft({ ...draft, [key]: next });
            }}
          />
        ))}
        <CareActions
          mode={mode}
          on={care !== undefined}
          pending={pending}
          onCancel={onClose}
          onStart={() => send(draft, onClose)}
          onStop={() => send(null, onClose)}
        />
      </div>
    </PopoverPanel>
  );
}

export function PullRequestCareControl({
  mode,
  strip,
  frame,
  onSet
}: {
  mode: ThemeMode;
  strip: GitStripView;
  /** The strip's bordered control look. */
  frame: CSSProperties;
  onSet: SetPullRequestCare;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const { care, pullRequest: pr } = strip;
  const live = pr?.state === "open" || pr?.state === "draft";
  const offered = live && !strip.careElsewhere;
  const number = care?.number ?? (offered ? pr.number : undefined);
  if (number === undefined) return null;
  const trouble = care ? troubleOf(care) : undefined;
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        className="cx-chrome-btn"
        title={trouble}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          ...frame,
          gap: 6,
          padding: "0 10px",
          flexShrink: 0,
          whiteSpace: "nowrap",
          ...sizeStyle("caption", "semibold"),
          color: trouble ? palette.warning : palette.ink
        }}
      >
        {care ? (
          <span
            aria-hidden="true"
            data-care-mark={trouble ? "trouble" : "on"}
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: trouble ? palette.warning : palette.accent
            }}
          />
        ) : null}
        {uiText(care ? "chat.git.lookingAfter" : "chat.git.lookAfter")}
      </button>
      {open ? (
        <CareBox
          key={number}
          mode={mode}
          number={number}
          care={care}
          onSet={onSet}
          onClose={() => setOpen(false)}
          anchorRef={anchorRef}
        />
      ) : null}
    </>
  );
}
