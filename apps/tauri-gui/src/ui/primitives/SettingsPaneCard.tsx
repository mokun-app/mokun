/**
 * Settings section — replica of Swift `SettingsPaneCard` / `SettingsCard`
 * (`Views/Settings/SettingsChrome.swift`): a sentence-case header (15
 * semibold ink, optional 13 px muted one-line subtitle) above one rounded card (`radii.card`,
 * panel fill, soft border). Every child becomes a row of that card with 16 px
 * padding and an inset hairline between rows; fragments and arrays are
 * flattened first, so a schema slot or a conditional group still yields one
 * row per element. A child whose component carries `settingsRole = "note"`
 * (`SettingsNote`) joins the row above it; `"bare"` sits outside the card and
 * splits it. A section whose title equals the pane title
 * (`SettingsPaneTitleContext`, Swift `settingsPaneTitle`) skips its title —
 * the pane header already says it — and keeps its accessory. `tone="danger"` is the "Danger zone".
 */

import {
  Children,
  Fragment,
  createContext,
  isValidElement,
  useContext,
  type JSX,
  type ReactElement,
  type ReactNode
} from "react";
import {
  elevation,
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  opacity,
  lineHeights,
  sizeStyle,
  roleStyle
} from "../theme/tokens.js";

/** Title of the pane showing the sections; null while search stacks panes. */
export const SettingsPaneTitleContext = createContext<string | null>(null);

/** How a child sits in a settings card (Swift `SettingsCardRole`). */
export type SettingsCardRole = "row" | "note" | "bare";

export type SettingsCardTone = "standard" | "danger";

/** Row padding inside a card (Swift `SettingsMetrics.rowInset`). */
export const SETTINGS_ROW_INSET = 16;
/** With the row's 36 px minimum, every row is 56 px (Swift `SettingsMetrics.rowVerticalInset`). @provenance design */
const ROW_VERTICAL_INSET = 10;
/** @provenance design Vertical row padding of a dense card (rows of chips). */
const DENSE_ROW_VERTICAL_INSET = 8;

export type SettingsCardBlock =
  { kind: "card"; cells: number[][] } | { kind: "bare"; index: number };

/** Pure grouping (Swift `SettingsCardLayout.blocks`). */
export function settingsCardBlocks(roles: readonly SettingsCardRole[]): SettingsCardBlock[] {
  const blocks: SettingsCardBlock[] = [];
  let cells: number[][] = [];
  roles.forEach((role, index) => {
    if (role === "row") {
      cells.push([index]);
    } else if (role === "note") {
      const last = cells[cells.length - 1];
      if (last) last.push(index);
      else cells.push([index]);
    } else {
      if (cells.length > 0) blocks.push({ kind: "card", cells });
      cells = [];
      blocks.push({ kind: "bare", index });
    }
  });
  if (cells.length > 0) blocks.push({ kind: "card", cells });
  return blocks;
}

function roleOf(element: ReactElement): SettingsCardRole {
  const type = element.type as { settingsRole?: SettingsCardRole } | string;
  if (typeof type === "object" || typeof type === "function") {
    return (type as { settingsRole?: SettingsCardRole }).settingsRole ?? "row";
  }
  return "row";
}

interface FlatChild {
  key: string;
  element: ReactNode;
  role: SettingsCardRole;
}

function flatten(children: ReactNode, prefix = ""): FlatChild[] {
  const out: FlatChild[] = [];
  Children.toArray(children).forEach((child, index) => {
    const key = `${prefix}${isValidElement(child) && child.key !== null ? child.key : index}`;
    if (isValidElement(child) && child.type === Fragment) {
      const props = child.props as { children?: ReactNode };
      out.push(...flatten(props.children, `${key}/`));
      return;
    }
    out.push({ key, element: child, role: isValidElement(child) ? roleOf(child) : "row" });
  });
  return out;
}

/** The rounded card a section's rows sit in (Swift `SettingsCard`). */
export function SettingsCard({
  mode,
  tone = "standard",
  dense = false,
  children
}: {
  mode: ThemeMode;
  tone?: SettingsCardTone;
  /** Rows of chips and short controls: a tighter vertical rhythm. */
  dense?: boolean;
  children: ReactNode;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const flat = flatten(children);
  if (flat.length === 0) return null;
  const blocks = settingsCardBlocks(flat.map((child) => child.role));
  const border =
    tone === "danger" ? withAlpha(palette.danger, 0.35) : withAlpha(palette.borderSoft, 0.82);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
      {blocks.map((block, blockIndex) => {
        if (block.kind === "bare") {
          const child = flat[block.index];
          return child ? <Fragment key={child.key}>{child.element}</Fragment> : null;
        }
        return (
          <div
            key={`card-${blockIndex}`}
            data-settings-card=""
            style={{
              display: "flex",
              flexDirection: "column",
              minWidth: 0,
              borderRadius: radii.card,
              background: palette.panelBackground,
              boxShadow: `inset 0 0 0 1px ${border}, ${elevation("raised")}`
            }}
          >
            {block.cells.map((cell, offset) => {
              const lead = flat[cell[0] ?? 0];
              return (
                <Fragment key={lead?.key ?? offset}>
                  {offset > 0 ? (
                    <div
                      aria-hidden="true"
                      style={{
                        height: 1,
                        marginInlineStart: SETTINGS_ROW_INSET,
                        background: withAlpha(palette.borderSoft, opacity.strong)
                      }}
                    />
                  ) : null}
                  <div
                    data-settings-row=""
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                      minWidth: 0,
                      padding: `${dense ? DENSE_ROW_VERTICAL_INSET : ROW_VERTICAL_INSET}px ${SETTINGS_ROW_INSET}px`
                    }}
                  >
                    {cell.map((index) => {
                      const child = flat[index];
                      return child ? <Fragment key={child.key}>{child.element}</Fragment> : null;
                    })}
                  </div>
                </Fragment>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export interface SettingsPaneCardProps {
  mode: ThemeMode;
  title: string;
  subtitle?: string;
  tone?: SettingsCardTone;
  /** Right of the header line (a compact control that belongs to the whole section). */
  accessory?: ReactNode;
  children: ReactNode;
}

/** Swift `SettingsSectionHeader`: sentence-case title, optional subtitle, optional accessory. */
export function SettingsSectionHeader({
  mode,
  title,
  subtitle,
  tone = "standard",
  accessory
}: {
  mode: ThemeMode;
  title: string;
  subtitle?: string | undefined;
  tone?: SettingsCardTone;
  accessory?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span
          role="heading"
          aria-level={3}
          style={{
            ...sizeStyle("sectionTitle", "semibold"), // Swift `MokunType.sectionTitle`, above a group header (14) and a row title (14)
            lineHeight: lineHeights.heading,
            color: tone === "danger" ? palette.danger : palette.ink
          }}
        >
          {title}
        </span>
        {subtitle ? (
          <span
            style={{
              ...sizeStyle("bodySmall"),
              lineHeight: lineHeights.sectionTitle,
              color: palette.inkMuted
            }}
          >
            {subtitle}
          </span>
        ) : null}
      </div>
      {accessory ? <div style={{ flexShrink: 0 }}>{accessory}</div> : null}
    </div>
  );
}

export function SettingsPaneCard({
  mode,
  title,
  subtitle,
  tone = "standard",
  accessory,
  children
}: SettingsPaneCardProps): JSX.Element | null {
  const isLead = useContext(SettingsPaneTitleContext) === title;
  // A section with no rows renders nothing, header included.
  if (flatten(children).length === 0) return null;
  return (
    <section
      aria-label={title}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        flexShrink: 0,
        minWidth: 0,
        fontFamily: fontStacks.chrome
      }}
    >
      {isLead ? (
        accessory ? (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>{accessory}</div>
        ) : null
      ) : (
        <SettingsSectionHeader
          mode={mode}
          title={title}
          subtitle={subtitle}
          tone={tone}
          accessory={accessory}
        />
      )}
      <SettingsCard mode={mode} tone={tone}>
        {children}
      </SettingsCard>
    </section>
  );
}

// A section nested in another section's children stands on its own (never a
// card inside a card).
SettingsPaneCard.settingsRole = "bare" as const;

export interface SettingsRowProps {
  mode: ThemeMode;
  title: ReactNode;
  /** Secondary description under the title. */
  detail?: ReactNode;
  /** ⓘ beside the title (`SettingsInfoGlyph`). */
  info?: ReactNode;
  /** Hover tooltip on the whole row. */
  help?: string | undefined;
  disabled?: boolean;
  /** The control, right-aligned. */
  children?: ReactNode;
}

/**
 * The settings row (Swift `SettingsRow`): title + secondary description left,
 * control right, at least one 36 px row high.
 */
export function SettingsRow({
  mode,
  title,
  detail,
  info,
  help,
  disabled = false,
  children
}: SettingsRowProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      title={help}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        minHeight: 36,
        minWidth: 0,
        opacity: disabled ? 0.55 : 1
      }}
    >
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, minWidth: 0 }}>
          {/* A path has no spaces: the title breaks anywhere rather than run under the control. */}
          <span
            style={{
              ...roleStyle("body", "medium"),
              color: palette.ink,
              minWidth: 0,
              overflowWrap: "anywhere"
            }}
          >
            {title}
          </span>
          {info}
        </span>
        {detail ? (
          <span
            style={{
              ...sizeStyle("bodySmall"),
              lineHeight: lineHeights.sectionTitle,
              color: palette.inkSecondary,
              overflowWrap: "anywhere"
            }}
          >
            {detail}
          </span>
        ) : null}
      </div>
      {children !== undefined && children !== null ? (
        <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8 }}>
          {children}
        </div>
      ) : null}
    </div>
  );
}
