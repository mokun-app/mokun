/**
 * The editor header's controls: the pause switch of a saved agent, the "Unsaved
 * changes" mark, the hint beside Save that takes you to the field it names,
 * and Back · Delete · Save.
 */

import { useState, type JSX } from "react";
import type { AgentSaveHint } from "../../domain/agent-editor.js";
import type { AgentView } from "../../domain/agents.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Switch } from "../../ui/primitives/Switch.js";
import { paletteFor, type ThemeMode, radii, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import type { Busy } from "./use-editor-session.js";

/** The field a save hint names (ids set by the Name and What it does cards). */
const HINT_FIELD: Readonly<Record<AgentSaveHint, string>> = {
  title: "agent-title",
  handle: "agent-handle",
  prompt: "agent-prompt",
  script: "agent-script"
};

/** Scrolls to a field and puts the cursor in it. */
export function focusField(id: string): void {
  const element = document.getElementById(id);
  if (!element) return;
  element.scrollIntoView?.({ block: "center", behavior: "smooth" });
  element.focus({ preventScroll: true });
}

/** The pause switch of a saved agent; it applies at once, not with Save, and follows the runtime's pushed state. */
export function PauseSwitch({
  mode,
  agent,
  paused,
  onSetPaused,
  onError
}: {
  mode: ThemeMode;
  agent: AgentView;
  /** The pause as last pushed by the runtime. */
  paused: boolean;
  onSetPaused: (agent: AgentView, paused: boolean) => Promise<string | null>;
  onError: (message: string | null) => void;
}): JSX.Element {
  // What the click asked for, shown until the runtime's own answer is in.
  const [asked, setAsked] = useState<boolean | null>(null);
  const toggle = async (): Promise<void> => {
    if (asked !== null) return;
    const next = !paused;
    setAsked(next);
    onError(null);
    try {
      const failure = await onSetPaused(agent, next);
      if (failure !== null) onError(failure);
    } finally {
      setAsked(null);
    }
  };
  return (
    <span
      title={uiText("agents.pause.takesEffect")}
      style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
    >
      <span>{uiText("agents.pause.editorLabel")}</span>
      <Switch
        mode={mode}
        size="small"
        checked={!(asked ?? paused)}
        label={uiText("agents.pause.editorLabel")}
        onToggle={() => void toggle()}
      />
    </span>
  );
}

/** A dot and a caption while the draft differs from what was saved. */
function UnsavedMark({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      role="status"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        ...sizeStyle("caption"),
        color: palette.inkMuted
      }}
    >
      <span
        aria-hidden="true"
        style={{ width: 6, height: 6, borderRadius: radii.pill, background: palette.accent }}
      />
      {uiText("agents.editor.unsaved")}
    </span>
  );
}

/** The quiet confirmation after Save: the editor stays open on the saved agent. */
function SavedMark({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      role="status"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        ...sizeStyle("caption"),
        color: palette.inkMuted
      }}
    >
      <PhosphorGlyph id="check-circle" size={iconSizes.inline} />
      {uiText("agents.editor.saved")}
    </span>
  );
}

/** What is missing before Save works; a click takes you to that field. */
export function SaveHint({ mode, hint }: { mode: ThemeMode; hint: AgentSaveHint }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      onClick={() => focusField(HINT_FIELD[hint])}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: 0,
        border: 0,
        background: "transparent",
        cursor: "default",
        font: "inherit",
        ...sizeStyle("caption"),
        color: palette.warning
      }}
    >
      <PhosphorGlyph id="warning" size={iconSizes.inline} />
      {uiText(`agents.editor.hint.${hint}`)}
    </button>
  );
}

export function EditorActions({
  mode,
  pause,
  canDelete,
  busy,
  ready,
  dirty,
  saved,
  hint,
  canRun,
  saveFirst,
  onRun,
  onBack,
  onDelete,
  onSave
}: {
  mode: ThemeMode;
  /** The agent's pause switch; absent for a new, imported or trigger-less editor. */
  pause: JSX.Element | null;
  canDelete: boolean;
  busy: Busy;
  ready: boolean;
  /** The draft differs from what was saved. */
  dirty: boolean;
  /** Saved just now and not edited since. */
  saved: boolean;
  /** A saved, editable agent can be run from here. */
  canRun: boolean;
  /** Running starts with a save (the form has unsaved changes). */
  saveFirst: boolean;
  onRun: () => void;
  /** Why Save is unavailable, when the draft is incomplete. */
  hint: AgentSaveHint | null;
  onBack: () => void;
  onDelete: () => void;
  onSave: () => void;
}): JSX.Element {
  return (
    <>
      {pause}
      {dirty ? <UnsavedMark mode={mode} /> : saved ? <SavedMark mode={mode} /> : null}
      {hint ? <SaveHint mode={mode} hint={hint} /> : null}
      {canRun ? (
        <Button mode={mode} disabled={!ready} onClick={onRun}>
          {busy === "run"
            ? uiText("agents.editor.testing")
            : saveFirst
              ? uiText("agents.editor.saveAndRun")
              : uiText("agents.list.runNow")}
        </Button>
      ) : null}
      <Button mode={mode} variant="ghost" onClick={onBack}>
        {uiText("agents.editor.back")}
      </Button>
      {canDelete ? (
        <Button mode={mode} variant="danger" disabled={busy !== null} onClick={onDelete}>
          {uiText("agents.editor.delete")}
        </Button>
      ) : null}
      <Button mode={mode} variant="primary" disabled={!ready} onClick={onSave}>
        {busy === "save" ? uiText("agents.editor.saving") : uiText("agents.editor.save")}
      </Button>
    </>
  );
}
