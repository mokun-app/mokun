/**
 * Cold-launch surface (Swift `WelcomeView`): the greeting, the three spaces —
 * Code, Chat, Design, equal in weight, the one used last marked with the
 * accent rim — and the recent folders.
 */
import type { JSX } from "react";
import type { ClientSurface } from "../../application/design-shell.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  radii,
  typeScale,
  type ThemeMode,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { WelcomeRecentSpaceRow, type WelcomeRecentSpace } from "./WelcomeRecentSpaceRow.js";
import { WelcomeSpaceCard } from "./WelcomeSpaceCard.js";
import { useWelcomeGreeting } from "./use-start-greeting.js";
import { uiText } from "../../i18n/ui-text.js";

export interface WelcomeViewProps {
  mode: ThemeMode;
  recentSpaces?: WelcomeRecentSpace[];
  greetingOverride?: string;
  /** The space the window showed last; its card carries the accent. */
  lastSurface?: ClientSurface;
  /** Code: its remembered folder, else the start view — never a dialog. */
  onOpenCode: () => void;
  onOpenChat: () => void;
  onOpenDesign: () => void;
  onOpenRecent: (space: WelcomeRecentSpace) => void;
  onRemoveRecent: (space: WelcomeRecentSpace) => void;
  busy?: ClientSurface | null;
  error?: string | null;
}

const SPACES: ReadonlyArray<{
  id: ClientSurface;
  label: string;
  glyph: "code" | "chats" | "palette";
  subtitle: string;
}> = [
  {
    id: "code",
    label: uiText("welcome.spaces.code.label"),
    glyph: "code",
    subtitle: uiText("welcome.spaces.code.subtitle")
  },
  {
    id: "chat",
    label: uiText("welcome.spaces.chat.label"),
    glyph: "chats",
    subtitle: uiText("welcome.spaces.chat.subtitle")
  },
  {
    id: "design",
    label: uiText("welcome.spaces.design.label"),
    glyph: "palette",
    subtitle: uiText("welcome.spaces.design.subtitle")
  }
];

export function WelcomeView({
  mode,
  recentSpaces = [],
  greetingOverride,
  lastSurface = "code",
  onOpenCode,
  onOpenChat,
  onOpenDesign,
  onOpenRecent,
  onRemoveRecent,
  busy = null,
  error = null
}: WelcomeViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const generatedGreeting = useWelcomeGreeting();
  const greeting = greetingOverride ?? generatedGreeting;
  const disabled = busy !== null;
  const actions: Record<ClientSurface, () => void> = {
    code: onOpenCode,
    chat: onOpenChat,
    design: onOpenDesign
  };

  return (
    <main
      style={{
        minHeight: "100vh",
        overflow: "auto",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        padding: "48px 32px",
        background: palette.windowBackground,
        color: palette.ink
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: typeScale.composerMaxWidth,
          display: "flex",
          flexDirection: "column",
          gap: 40
        }}
      >
        <header style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }}>
          <img
            src="/mokun-logo.png"
            alt="Mokun"
            width={56}
            height={56}
            style={{ display: "block" }}
          />
          <h1 style={{ margin: 0, textAlign: "center", ...roleStyle("pageTitle") }}>{greeting}</h1>
        </header>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {error ? (
            <div
              role="alert"
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                padding: "12px 16px",
                borderRadius: radii.card,
                background: palette.panelMuted
              }}
            >
              <span style={{ color: palette.warning, flexShrink: 0, display: "inline-flex" }}>
                <PhosphorGlyph id="warning" size={iconSizes.control} />
              </span>
              <span
                style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary, lineHeight: 1.5 }}
              >
                {error}
              </span>
            </div>
          ) : null}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: 12
            }}
          >
            {SPACES.map((space) => (
              <WelcomeSpaceCard
                key={space.id}
                mode={mode}
                label={space.label}
                surface={space.id}
                subtitle={space.subtitle}
                lastUsed={space.id === lastSurface}
                busy={busy === space.id}
                disabled={disabled}
                onClick={actions[space.id]}
              />
            ))}
          </div>
        </div>

        <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div
            style={{
              display: "flex",
              alignItems: "baseline",
              gap: 12,
              padding: "0 12px",
              minWidth: 0
            }}
          >
            <h2 style={{ margin: 0, ...roleStyle("panelTitle") }}>{uiText("welcome.recent")}</h2>
            <span
              style={{
                ...sizeStyle("bodySmall"),
                color: palette.inkSecondary,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {uiText("welcome.recentSubtitle")}
            </span>
          </div>
          {recentSpaces.length === 0 ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                padding: 16,
                borderRadius: radii.card,
                border: `1px dashed ${palette.borderSoft}`
              }}
            >
              <strong style={{ ...sizeStyle("body") }}>{uiText("welcome.emptyTitle")}</strong>
              <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
                {uiText("welcome.emptyText")}
              </span>
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))",
                columnGap: 8,
                rowGap: 4
              }}
            >
              {recentSpaces.slice(0, 6).map((space) => (
                <WelcomeRecentSpaceRow
                  key={space.id}
                  mode={mode}
                  space={space}
                  disabled={disabled}
                  onOpen={() => onOpenRecent(space)}
                  onRemove={() => onRemoveRecent(space)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
