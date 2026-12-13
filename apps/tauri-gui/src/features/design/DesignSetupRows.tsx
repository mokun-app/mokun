/**
 * The rows of "Set up your design system" (`DesignSystemSetup.tsx`): one
 * source per row — its title, a browse button (the native picker), an
 * optional explainer — and the picked items as removable chips.
 */

import type { JSX, ReactNode } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { DesignChoiceChip } from "./DesignChoiceChip.js";
import { uiText } from "../../i18n/ui-text.js";
import { TextField } from "../../ui/primitives/TextField.js";

export function DesignSetupSourceRow(props: {
  mode: ThemeMode;
  title: string;
  /** One explainer line under the row (what is read, what never leaves this computer). */
  note?: string;
  /** The native picker; absent without the desktop app. */
  browse?: { label: string; onClick: () => void };
  /** A picker row without the desktop app: says so instead of a button. */
  needsDesktop?: boolean;
  /** The last row draws no divider. */
  last?: boolean;
  children?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      style={{
        display: "grid",
        gap: 8,
        padding: "14px 16px",
        borderBottom: props.last ? undefined : `1px solid ${withAlpha(palette.borderSoft, 0.7)}`
      }}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(140px, 200px) minmax(0, 1fr)",
          alignItems: "center",
          gap: 12
        }}
      >
        <span style={{ ...sizeStyle("label", "semibold"), color: palette.ink }}>{props.title}</span>
        {props.browse ? (
          <Button
            mode={props.mode}
            size="compact"
            variant="secondary"
            onClick={props.browse.onClick}
          >
            {props.browse.label}
          </Button>
        ) : props.needsDesktop ? (
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {uiText("design.setupRows.needsDesktop")}
          </span>
        ) : null}
      </div>
      {props.children ?? null}
      {props.note ? (
        <span style={{ ...sizeStyle("caption"), lineHeight: 1.45, color: palette.inkMuted }}>
          {props.note}
        </span>
      ) : null}
    </div>
  );
}

export function SetupChips(props: {
  mode: ThemeMode;
  glyph: string;
  items: ReadonlyArray<{ id: string; label: string }>;
  onRemove: (id: string) => void;
}): JSX.Element | null {
  if (props.items.length === 0) return null;
  return (
    <div role="group" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {props.items.map((item) => (
        <DesignChoiceChip
          key={item.id}
          mode={props.mode}
          role="none"
          selected={false}
          title={item.label}
          onRemove={() => props.onRemove(item.id)}
          removeLabel={uiText("design.common.removeItem", { name: item.label })}
        >
          <PhosphorGlyph id={props.glyph} size={iconSizes.tiny} />
          {item.label}
        </DesignChoiceChip>
      ))}
    </div>
  );
}

/**
 * A row that collects links: a field with Add (Enter adds too), then the
 * links as removable chips — repositories and websites alike.
 */
export function DesignSetupLinkRow(props: {
  mode: ThemeMode;
  title: string;
  note?: string;
  /** The field's accessible name. */
  fieldLabel: string;
  placeholder: string;
  draft: string;
  onDraft: (text: string) => void;
  onAdd: () => void;
  glyph: string;
  links: readonly string[];
  onRemove: (link: string) => void;
}): JSX.Element {
  const { mode } = props;
  return (
    <DesignSetupSourceRow
      mode={mode}
      title={props.title}
      {...(props.note ? { note: props.note } : {})}
    >
      <div style={{ display: "flex", gap: 6 }}>
        <TextField
          mode={mode}
          fluid
          aria-label={props.fieldLabel}
          value={props.draft}
          placeholder={props.placeholder}
          onChange={(event) => props.onDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            props.onAdd();
          }}
          style={{ flex: 1 }}
        />
        <Button
          mode={mode}
          size="compact"
          variant="secondary"
          disabled={!props.draft.trim()}
          onClick={props.onAdd}
        >
          {uiText("design.common.add")}
        </Button>
      </div>
      <SetupChips
        mode={mode}
        glyph={props.glyph}
        items={props.links.map((link) => ({ id: link, label: link }))}
        onRemove={props.onRemove}
      />
    </DesignSetupSourceRow>
  );
}
