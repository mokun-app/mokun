/**
 * Transcript divider of a context compaction (runtime `context_compacted`
 * row): a label between two hairlines that fade out toward the edges. The
 * title is the runtime's text in the UI language; a completed checkpoint
 * opens to a card with what the model continued from, or to the raw summary
 * when an older runtime sent no digest. Mac: `CompactionDividerRow.swift`.
 */

import { useId, useState, type CSSProperties, type JSX } from "react";
import type {
  CompactionCheckpointView,
  CompactionDigestSection
} from "../../domain/compaction-checkpoint.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { fontStacks, sizeStyle } from "../../ui/theme/type-roles.js";
import {
  iconSizes,
  motion,
  opacity,
  paletteFor,
  radii,
  withAlpha,
  type ThemePalette,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { Reveal } from "./Reveal.js";

export interface CompactionDividerProps {
  mode: ThemeMode;
  title: string;
  checkpoint: CompactionCheckpointView;
}

export function CompactionDivider({
  mode,
  title,
  checkpoint
}: CompactionDividerProps): JSX.Element {
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const bodyId = useId();
  const expandable = checkpoint.digest !== undefined || checkpoint.summary !== undefined;
  const failed = checkpoint.status === "failed";
  const tint = failed ? palette.danger : hover ? palette.ink : palette.railInk;
  const hairline = withAlpha(palette.railInk, opacity.tintStrong);
  const label = (
    <>
      <PhosphorGlyph
        id={checkpoint.status === "running" ? "circle-notch" : failed ? "warning" : "arrows-in"}
        size={iconSizes.chevron}
      />
      <span>{title}</span>
      {expandable ? (
        <span
          aria-hidden="true"
          style={{
            display: "inline-flex",
            opacity: opacity.dimmed,
            transform: open ? "rotate(90deg)" : "none",
            transition: `transform ${motion.quick}`
          }}
        >
          <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
        </span>
      ) : null}
    </>
  );
  return (
    <div data-compaction={checkpoint.status} style={{ padding: "6px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span aria-hidden="true" style={line("to right", hairline)} />
        {expandable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((value) => !value)}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            style={{ ...labelStyle(tint), transition: `color ${motion.quick}` }}
          >
            {label}
          </button>
        ) : (
          <span role="status" style={labelStyle(tint)}>
            {label}
          </span>
        )}
        <span aria-hidden="true" style={line("to left", hairline)} />
      </div>
      {expandable ? (
        <Reveal open={open}>
          <div id={bodyId} data-compaction-summary="" style={cardStyle(palette)}>
            {checkpoint.digest ? (
              <Digest sections={checkpoint.digest} palette={palette} />
            ) : (
              <div
                style={{
                  ...sizeStyle("caption"),
                  color: palette.inkSecondary,
                  whiteSpace: "pre-wrap"
                }}
              >
                {checkpoint.summary}
              </div>
            )}
          </div>
        </Reveal>
      ) : null}
    </div>
  );
}

function Digest({
  sections,
  palette
}: {
  sections: CompactionDigestSection[];
  palette: ThemePalette;
}): JSX.Element {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "76px minmax(0, 1fr)",
        columnGap: 14,
        rowGap: 10
      }}
    >
      {sections.map((section, index) => (
        <DigestSection key={index} section={section} first={index === 0} palette={palette} />
      ))}
    </div>
  );
}

function DigestSection({
  section,
  first,
  palette
}: {
  section: CompactionDigestSection;
  first: boolean;
  palette: ThemePalette;
}): JSX.Element {
  const inkColor = first ? palette.ink : palette.inkSecondary;
  return (
    <>
      <div style={{ ...sizeStyle("sectionLabel", "medium"), color: palette.railInk }}>
        {section.heading}
      </div>
      <div
        style={{
          minWidth: 0,
          display: "flex",
          flexDirection: section.code ? "row" : "column",
          flexWrap: section.code ? "wrap" : "nowrap",
          gap: section.code ? 6 : 4
        }}
      >
        {section.items.map((item, index) =>
          section.code ? (
            <code
              key={index}
              title={item}
              style={{
                ...sizeStyle("badge"),
                fontFamily: fontStacks.mono,
                color: inkColor,
                background: palette.inlineCodeFill,
                borderRadius: radii.segment,
                padding: "2px 8px",
                maxWidth: "100%",
                overflowWrap: "anywhere"
              }}
            >
              {item}
            </code>
          ) : (
            <div
              key={index}
              title={item}
              style={{
                ...sizeStyle("caption"),
                color: inkColor,
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
                overflow: "hidden",
                overflowWrap: "anywhere"
              }}
            >
              {item}
            </div>
          )
        )}
      </div>
    </>
  );
}

/** A hairline that is strongest next to the label and gone at the outer edge. */
function line(direction: "to right" | "to left", ink: string): CSSProperties {
  return {
    flex: 1,
    height: 1,
    background: `linear-gradient(${direction}, transparent, ${ink})`
  };
}

function cardStyle(palette: ThemePalette): CSSProperties {
  return {
    margin: "8px 24px 0",
    padding: "12px 16px",
    boxSizing: "border-box",
    border: `1px solid ${palette.borderSoft}`,
    borderRadius: radii.panel,
    background: palette.panelBackground,
    minWidth: 0
  };
}

function labelStyle(color: string): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 0",
    border: "none",
    background: "none",
    font: "inherit",
    ...sizeStyle("sectionLabel", "medium"),
    color
  };
}
