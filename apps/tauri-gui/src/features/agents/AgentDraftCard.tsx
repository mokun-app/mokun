/**
 * The confirm card of a model draft: title, `@` handle, when it runs, an
 * excerpt of the instructions, what it may do and anything that was dropped,
 * with Edit (the editor, pre-filled), Create (saved as shown) and Create and
 * simulate (saved, then a dry run).
 */

import type { JSX } from "react";
import type { DraftConfirmView } from "../../domain/agent-draft-confirm.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  fontStacks,
  paletteFor,
  radii,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

function Line({
  mode,
  glyph,
  label,
  children
}: {
  mode: ThemeMode;
  glyph: string;
  label: string;
  children: JSX.Element | string;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
      <span
        title={label}
        role="img"
        aria-label={label}
        style={{ display: "inline-flex", color: palette.inkMuted, transform: "translateY(2px)" }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.control} />
      </span>
      <div style={{ flex: 1, minWidth: 0, ...sizeStyle("bodySmall"), color: palette.ink }}>
        {children}
      </div>
    </div>
  );
}

export function AgentDraftCard({
  mode,
  view,
  showTriggers,
  creatable,
  creating,
  error,
  onEdit,
  onCreate,
  onCreateAndSimulate,
  onDismiss
}: {
  mode: ThemeMode;
  view: DraftConfirmView;
  /** The Code tab edits no triggers. */
  showTriggers: boolean;
  /** False: the editor must settle a part (no handle yet) before it can be created. */
  creatable: boolean;
  creating: boolean;
  error: string | null;
  onEdit: () => void;
  onCreate: () => void;
  /** Create, then dry-run it at once: the safe first look at what it would do. */
  onCreateAndSimulate: () => void;
  onDismiss: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={uiText("agents.draft.title")}
      style={{
        display: "grid",
        gap: 12,
        padding: 16,
        borderRadius: radii.emptyCard,
        border: `1px solid ${palette.accentFill}`,
        background: palette.panelBackground
      }}
    >
      <header style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
        <strong style={{ ...sizeStyle("body"), color: palette.ink }}>
          {view.title || uiText("agents.editor.newTitle")}
        </strong>
        {view.handle ? (
          <code
            style={{
              fontFamily: fontStacks.mono,
              ...sizeStyle("caption"),
              color: palette.inkMuted
            }}
          >
            @{view.handle}
          </code>
        ) : null}
      </header>
      {showTriggers ? (
        <Line mode={mode} glyph="clock" label={uiText("agents.draft.when")}>
          {view.triggers.length > 0
            ? view.triggers.join(" · ")
            : uiText("agents.trigger.manualOnly")}
        </Line>
      ) : null}
      <Line mode={mode} glyph="chat-circle" label={uiText("agents.draft.what")}>
        <span style={{ whiteSpace: "pre-wrap", fontFamily: fontStacks.prose }}>{view.excerpt}</span>
      </Line>
      {view.grantsSummary ? (
        <Line mode={mode} glyph="shield" label={uiText("agents.draft.mayDo")}>
          {view.grantsSummary}
        </Line>
      ) : null}
      {view.warnings.map((warning) => (
        <Line
          key={warning}
          mode={mode}
          glyph="warning"
          label={uiText("agents.draft.warning.label")}
        >
          <span style={{ color: palette.inkSecondary }}>{warning}</span>
        </Line>
      ))}
      {!creatable ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("agents.draft.needsEdit")}
        </span>
      ) : null}
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button mode={mode} variant="ghost" disabled={creating} onClick={onDismiss}>
          {uiText("agents.cancel")}
        </Button>
        <Button mode={mode} disabled={creating} onClick={onEdit}>
          {uiText("agents.draft.edit")}
        </Button>
        <Button mode={mode} disabled={!creatable || creating} onClick={onCreate}>
          {creating ? uiText("agents.editor.saving") : uiText("agents.draft.create")}
        </Button>
        <Button
          mode={mode}
          variant="primary"
          disabled={!creatable || creating}
          onClick={onCreateAndSimulate}
        >
          {uiText("agents.draft.createAndSimulate")}
        </Button>
      </div>
    </section>
  );
}
