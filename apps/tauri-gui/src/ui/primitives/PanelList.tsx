/**
 * The parts of a content panel's list (inspector Overview, project home, library lists) on the
 * text ladder of `hierarchyTiers` — Swift `MokunPanelList.swift`: a stack of flat sections with a
 * hairline between them, a section's header, a group label, and a list row with a neutral tile.
 */

import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  type ComponentPropsWithoutRef,
  type JSX,
  type ReactNode,
  type Ref
} from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { panelListMetrics, tierStyle } from "../theme/hierarchy.js";
import {
  iconSizes,
  opacity,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  withAlpha,
  type ThemeMode
} from "../theme/tokens.js";
import { Divider } from "./Divider.js";

const truncated = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

/**
 * A section's header: the title on the section tier, the count as a quiet value, then an optional
 * accessory (the section's own controls, outside the toggle). With `onToggle` it is a disclosure:
 * the chevron trails the title and pressing it opens or closes the section; without, a plain heading.
 */
export function PanelSectionHeader({
  mode,
  title,
  count,
  open = true,
  onToggle,
  accessory
}: {
  mode: ThemeMode;
  title: string;
  count?: string | undefined;
  open?: boolean;
  onToggle?: (() => void) | undefined;
  accessory?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  const label = (
    <>
      <span style={tierStyle(mode, "section")}>{title}</span>
      {count === undefined ? null : (
        <>
          {/* A space keeps the accessible name "Files 12" apart from the title. */}{" "}
          <span
            style={{
              ...tierStyle(mode, "section", { weight: "regular", ink: "inkMuted" }),
              fontVariantNumeric: "tabular-nums"
            }}
          >
            {count}
          </span>
        </>
      )}
    </>
  );
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        minHeight: panelListMetrics.headerHeight
      }}
    >
      <h3 style={{ margin: 0, flex: 1, minWidth: 0 }}>
        {onToggle ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              width: "100%",
              height: panelListMetrics.headerHeight,
              padding: 0,
              textAlign: "start"
            }}
          >
            {label}
            <span
              aria-hidden="true"
              style={{
                display: "inline-flex",
                marginInlineStart: "auto",
                color: palette.inkMuted,
                transform: open ? "rotate(90deg)" : undefined
              }}
            >
              <PhosphorGlyph id="caret-right" size={iconSizes.tiny} />
            </span>
          </button>
        ) : (
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>{label}</span>
        )}
      </h3>
      {accessory}
    </div>
  );
}

/** A label that sorts a section's rows ("Created", "Uploaded"), with an optional count as a quiet detail. */
export function PanelGroupLabel({
  mode,
  title,
  count
}: {
  mode: ThemeMode;
  title: string;
  count?: string | undefined;
}): JSX.Element {
  return (
    <h4
      style={{
        margin: 0,
        paddingTop: 8,
        display: "flex",
        alignItems: "baseline",
        gap: 8,
        ...tierStyle(mode, "group")
      }}
    >
      <span style={truncated}>{title}</span>
      {count === undefined ? null : (
        <span style={{ ...tierStyle(mode, "detail"), fontVariantNumeric: "tabular-nums" }}>
          {count}
        </span>
      )}
    </h4>
  );
}

/**
 * The sections of a content panel, flat on the ground: a hairline with the same air above and below
 * it between two sections; the panel's own padding frames the stack. A section the children leave
 * out (`null`, `false`, an empty fragment) takes its hairline with it; a fragment's children count as
 * sections of their own.
 */
export function PanelStack({
  mode,
  children
}: {
  mode: ThemeMode;
  children: ReactNode;
}): JSX.Element {
  const sections = flattenSections(children);
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {sections.map((section, index) => (
        <Fragment key={isValidElement(section) && section.key !== null ? section.key : index}>
          {index === 0 ? null : (
            <Divider
              mode={mode}
              style={{
                marginTop: panelListMetrics.sectionPadding,
                marginBottom: panelListMetrics.sectionPadding
              }}
            />
          )}
          {section}
        </Fragment>
      ))}
    </div>
  );
}

/** The children without `null` / `false` and with fragments opened, so each section counts once. */
function flattenSections(children: ReactNode, prefix = ""): ReactNode[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return [child];
    const key = `${prefix}${child.key ?? ""}`;
    return child.type === Fragment
      ? flattenSections(child.props.children, key)
      : [prefix === "" ? child : cloneElement(child, { key })];
  });
}

/** One section of a `PanelStack`: its header over its rows, with the panel's gap between them. */
export function PanelSection({
  label,
  children
}: {
  label: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <section aria-label={label} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {children}
    </section>
  );
}

/** The neutral tile of a list row: a glyph, a letter or an image on a 12 % tint of the secondary ink. */
export function PanelTile({
  mode,
  glyph,
  letter,
  image,
  icon
}: {
  mode: ThemeMode;
  glyph?: string;
  letter?: string;
  /** Replaces the glyph (a file's thumbnail). */
  image?: string | null | undefined;
  /** A small picture in place of the glyph, at the glyph's place (a source's favicon). */
  icon?: string | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      aria-hidden="true"
      style={{
        width: tileSizes.md,
        height: tileSizes.md,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        borderRadius: radii.tile,
        color: palette.inkSecondary,
        // A site's icon is drawn for a light page: on a dark surface it gets a light ground.
        background:
          icon && mode === "dark"
            ? withAlpha(palette.ink, opacity.nearSolid)
            : withAlpha(palette.inkSecondary, opacity.tint)
      }}
    >
      {image ? (
        <img
          src={image}
          alt=""
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      ) : icon ? (
        <img
          src={icon}
          alt=""
          draggable={false}
          style={{ width: iconSizes.toolbar, height: iconSizes.toolbar, display: "block" }}
        />
      ) : letter !== undefined ? (
        <span style={sizeStyle("caption", "semibold")}>{letter}</span>
      ) : glyph ? (
        <PhosphorGlyph id={glyph} size={iconSizes.control} />
      ) : null}
    </span>
  );
}

export interface PanelListRowProps extends Omit<
  ComponentPropsWithoutRef<"button">,
  "children" | "style" | "title"
> {
  mode: ThemeMode;
  tile: ReactNode;
  /** A string is tail-truncated; pass a node to truncate otherwise (a file name keeps its extension). */
  title: ReactNode;
  detail?: string | null | undefined;
  /** The row's own tooltip (`title` is the visible name). */
  tooltip?: string | undefined;
  trailing?: ReactNode;
  buttonRef?: Ref<HTMLButtonElement>;
}

/** One entry of a panel list: the tile, the title on the row tier over an optional detail line, a trailing tag. */
export function PanelListRow({
  mode,
  tile,
  title,
  detail,
  tooltip,
  trailing,
  buttonRef,
  ...button
}: PanelListRowProps): JSX.Element {
  return (
    <button
      type="button"
      ref={buttonRef}
      title={tooltip}
      className="cx-hover-row"
      {...button}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: "calc(100% + 16px)",
        minHeight: panelListMetrics.rowMinHeight,
        margin: "0 -8px",
        padding: "0 8px",
        boxSizing: "border-box",
        textAlign: "start",
        borderRadius: radii.row
      }}
    >
      {tile}
      <span style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
        <span style={{ ...tierStyle(mode, "row"), ...truncated }}>{title}</span>
        {detail ? (
          <span style={{ ...tierStyle(mode, "detail"), ...truncated }}>{detail}</span>
        ) : null}
      </span>
      {trailing}
    </button>
  );
}
