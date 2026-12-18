/** The chooser: memories by prompt, or chats and projects from an export — dropped or picked. */

import type { JSX, ReactNode } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ProviderIcon } from "../../ui/icons/ProviderIcon.js";
import { Button } from "../../ui/primitives/Button.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { StepHeading } from "../onboarding/StepHeading.js";
import type { ImportDropPort } from "./import-deps.js";
import { ImportDropZone } from "./ImportDropZone.js";

/** The assistants' own help articles on exporting; without a language in the address they open in the reader's. */
export const EXPORT_GUIDES = {
  ChatGPT: "https://help.openai.com/articles/7260999",
  Claude: "https://support.claude.com/articles/9450526"
} as const;

/** Chips under the cards: a guide link, or the app's name with its one-line detail as tooltip. */
const EXPORT_CHIPS = [
  { name: "ChatGPT", detail: "chatgpt", icon: "chatgpt" },
  { name: "Claude", detail: "claude", icon: "anthropic" },
  { name: "Gemini", detail: "gemini" },
  { name: "Open WebUI", detail: "openWebui" },
  { name: "LibreChat", detail: "libreChat" },
  { name: "LM Studio", detail: "lmStudio" }
] as const;

function Mark({ mode, id }: { mode: ThemeMode; id: string }): JSX.Element {
  const ink = paletteFor(mode).inkSecondary;
  return <ProviderIcon id={id} size={iconSizes.inline} isActive accent={ink} muted={ink} />;
}

function Card({
  mode,
  kind,
  glyph,
  logos,
  more,
  children
}: {
  mode: ThemeMode;
  kind: "memories" | "chats";
  glyph: string;
  logos: readonly string[];
  more: string;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  const copy = `importAssistants.chooser.${kind}` as const;
  return (
    <section
      aria-label={uiText(`${copy}.title`)}
      style={{
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: "20px 24px",
        borderRadius: radii.emptyCard,
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span
          aria-hidden="true"
          style={{
            width: 42,
            height: 42,
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radii.cluster,
            background: withAlpha(palette.accent, 0.12),
            color: palette.accent
          }}
        >
          <PhosphorGlyph id={glyph} size={iconSizes.prominent} />
        </span>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <h2 style={{ margin: 0, ...sizeStyle("sectionTitle", "semibold"), color: palette.ink }}>
            {uiText(`${copy}.title`)}
          </h2>
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
            {uiText(`${copy}.badge`)}
          </span>
        </div>
      </div>
      <p style={{ margin: 0, ...sizeStyle("body"), lineHeight: 1.5, color: palette.inkSecondary }}>
        {uiText(`${copy}.text`)}
      </p>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          ...sizeStyle("caption"),
          color: palette.inkMuted
        }}
      >
        {logos.map((id) => (
          <Mark key={id} mode={mode} id={id} />
        ))}
        <span>{more}</span>
      </div>
      <div style={{ marginTop: "auto", paddingTop: 4 }}>{children}</div>
    </section>
  );
}

function PromptSteps({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  const badge = (n: number): JSX.Element => (
    <span
      aria-hidden="true"
      style={{
        width: tileSizes.xs,
        height: tileSizes.xs,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.pill,
        background: palette.panelBackground,
        color: palette.accent,
        ...sizeStyle("caption", "semibold")
      }}
    >
      {n}
    </span>
  );
  return (
    <div
      style={{
        height: 40,
        boxSizing: "border-box",
        padding: "0 14px",
        display: "flex",
        alignItems: "center",
        gap: 8,
        borderRadius: radii.cluster,
        background: palette.panelMuted,
        ...sizeStyle("bodySmall"),
        color: palette.inkSecondary
      }}
    >
      {badge(1)}
      {uiText("importAssistants.chooser.memories.stepCopy")}
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
        <PhosphorGlyph id="arrow-right" size={iconSizes.inline} />
      </span>
      {badge(2)}
      {uiText("importAssistants.chooser.memories.stepPaste")}
    </div>
  );
}

export function ImportChooser({
  mode,
  busy,
  error,
  canPick,
  drop,
  onPaste,
  onPick,
  onDrop,
  onOpenUrl
}: {
  mode: ThemeMode;
  busy: boolean;
  error: string | null;
  /** The native picker exists (desktop app). */
  canPick: boolean;
  drop: ImportDropPort | null;
  onPaste: () => void;
  onPick: (kind: "files" | "folder") => void;
  onDrop: () => void;
  onOpenUrl: (url: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("importAssistants.chooser.title")}
        subtitle={uiText("importAssistants.chooser.subtitle")}
      />
      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 16 }}>
        <Card
          mode={mode}
          kind="memories"
          glyph="chat-circle"
          logos={["chatgpt", "anthropic"]}
          more={uiText("importAssistants.chooser.memories.more")}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <PromptSteps mode={mode} />
            <Button
              mode={mode}
              variant="primary"
              size="large"
              disabled={busy}
              style={{ width: "100%" }}
              onClick={onPaste}
            >
              {uiText("importAssistants.chooser.memories.action")}
            </Button>
          </div>
        </Card>
        <Card
          mode={mode}
          kind="chats"
          glyph="tray-arrow-down"
          logos={["chatgpt", "anthropic", "lmstudio"]}
          more={uiText("importAssistants.chooser.chats.more")}
        >
          <ImportDropZone
            mode={mode}
            busy={busy}
            canPick={canPick}
            drop={drop}
            onDrop={onDrop}
            onPick={onPick}
          />
        </Card>
      </div>
      {canPick ? null : (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
          {uiText("importAssistants.chooser.noPicker")}
        </span>
      )}
      <section
        aria-label={uiText("importAssistants.chooser.gridTitle")}
        style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
      >
        <h3
          style={{
            margin: 0,
            marginInlineEnd: 4,
            ...sizeStyle("bodySmall"),
            color: palette.inkMuted
          }}
        >
          {uiText("importAssistants.chooser.gridTitle")}
        </h3>
        {EXPORT_CHIPS.map((chip) => {
          const guide = chip.name in EXPORT_GUIDES ? chip.name : null;
          const label = (
            <>
              {chip.name}
              {guide ? <PhosphorGlyph id="arrow-square-out" size={iconSizes.chevron} /> : null}
            </>
          );
          const title = uiText(`importAssistants.chooser.grid.${chip.detail}`);
          return guide ? (
            <Chip
              key={chip.name}
              mode={mode}
              title={title}
              onClick={() => onOpenUrl(EXPORT_GUIDES[guide as keyof typeof EXPORT_GUIDES])}
            >
              <span
                aria-label={`${chip.name}: ${uiText("importAssistants.chooser.exportGuide")}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
              >
                {label}
              </span>
            </Chip>
          ) : (
            <Chip key={chip.name} mode={mode} title={title}>
              {label}
            </Chip>
          );
        })}
      </section>
    </>
  );
}
