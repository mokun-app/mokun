/**
 * Citation chips — layout replica of `CitationChipsView` + `CitationHoverCard`
 * (`CitationViews.swift`): an uppercase "Sources" label, a chip row (round
 * accent badge, globe glyph, domain capsule with hover tint), and a 280px
 * hover card (title, 4-line snippet, mono URL). `CitationInlineChip` paints
 * the same badge inline for `[n](<url>)` links in prose. Only
 * `citationOpenTarget` URLs become links: http(s) opens in the OS browser,
 * attachment `file:` citations open through the native managed-path opener;
 * anything else is dropped.
 */

import type { JSX, MouseEvent } from "react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { citationOpenTarget, type CitationOpenTarget } from "../../ui/markdown/safe-link-policy.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  chatSize,
  fontStacks,
  paletteFor,
  typeScale,
  withAlpha,
  type ThemeMode,
  radii,
  elevation,
  layers,
  weights,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Eyebrow } from "../../ui/primitives/Eyebrow.js";
import { HorizontalStrip } from "../../ui/primitives/HorizontalStrip.js";
import {
  desktopBridgeAvailable,
  openExternalUrl,
  openManagedPath
} from "../../infrastructure/tauri/desktop-bridge.js";
import { citationChipMetrics, citationHostLabel } from "./inline-citations.js";
import { uiText } from "../../i18n/ui-text.js";

/** Opens a citation: http(s) in the OS browser, attachment `file:` sources via the managed-path opener. */
export function openCitationSource(event: MouseEvent, target: CitationOpenTarget): void {
  event.preventDefault();
  if (target.kind === "managedPath") {
    // Local file: never a web fallback — Rust validates managed and indexed roots.
    if (desktopBridgeAvailable()) void openManagedPath(target.path).catch(() => undefined);
    return;
  }
  const { href } = target;
  void openExternalUrl(href).catch(() => {
    window.open(href, "_blank", "noopener,noreferrer");
  });
}

/** Swift `CitationInlineChip.chipBadgeImage`: solid accent disc, white digits. */
export function CitationBadge({
  mode,
  number,
  fontSize
}: {
  mode: ThemeMode;
  number: number;
  fontSize: number;
}): JSX.Element {
  const { diameter, digitSize } = citationChipMetrics(number, fontSize);
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: diameter,
        height: diameter,
        flexShrink: 0,
        borderRadius: "50%",
        background: paletteFor(mode).accentFill,
        color: paletteFor(mode).onAccent,
        fontFamily: fontStacks.mono,
        fontSize: digitSize,
        fontWeight: weights.semibold,
        fontVariantNumeric: "tabular-nums",
        lineHeight: 1
      }}
    >
      {number}
    </span>
  );
}

/**
 * Inline prose chip for a `[n](<url>)` citation link — the NSTextAttachment
 * disc whose bottom sits `baselineOffset` above the text baseline (an
 * overflow-hidden inline-block aligns its bottom edge to the baseline).
 */
export function CitationInlineChip({
  mode,
  number,
  href,
  fontSize
}: {
  mode: ThemeMode;
  number: number;
  href: string;
  fontSize: number;
}): JSX.Element {
  const { diameter, baselineOffset } = citationChipMetrics(number, fontSize);
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={uiText("chat.citations.source", { number })}
      title={href}
      data-role="citation-chip"
      onClick={(event) => {
        const target = citationOpenTarget(href);
        if (target) openCitationSource(event, target);
        else event.preventDefault();
      }}
      style={{
        display: "inline-block",
        overflow: "hidden",
        height: diameter,
        verticalAlign: `${baselineOffset}px`,
        margin: "0 1px",
        textDecoration: "none",
        lineHeight: 0
      }}
    >
      <CitationBadge mode={mode} number={number} fontSize={fontSize} />
    </a>
  );
}

const CAP = 8;

export interface CitationsProps {
  mode: ThemeMode;
  citations: unknown;
  /** Chat font size — sizes the badge and domain label (Swift `chatFontSize`). */
  fontSize?: number;
}

export function Citations({
  mode,
  citations,
  fontSize = typeScale.chatBase
}: CitationsProps): JSX.Element | null {
  if (!Array.isArray(citations)) return null;
  const seen = new Set<string>();
  const links: Array<{
    href: string;
    target: CitationOpenTarget;
    domain: string;
    title: string | null;
    snippet: string | null;
    number: number;
  }> = [];
  // Numbers follow the deduped source order (the same order inline `[n]`
  // chips resolve against), so an unsafe URL leaves a gap, never a shift.
  let position = 0;
  for (const citation of citations) {
    if (position >= CAP) break;
    if (typeof citation !== "object" || citation === null) continue;
    const record = citation as Record<string, unknown>;
    if (typeof record.url !== "string" || seen.has(record.url)) continue;
    seen.add(record.url);
    position += 1;
    const target = citationOpenTarget(record.url);
    if (!target) continue;
    const title =
      typeof record.title === "string" && record.title.trim().length > 0 ? record.title : null;
    const snippet =
      typeof record.snippet === "string" && record.snippet.trim().length > 0
        ? record.snippet
        : null;
    links.push({
      href: target.href,
      target,
      domain: citationHostLabel(target),
      title,
      snippet,
      number: position
    });
  }
  if (links.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <Eyebrow mode={mode} style={{ display: "block" }}>
        {uiText("chat.citations.sources")}
      </Eyebrow>
      <HorizontalStrip role="list" aria-label={uiText("chat.citations.sources")} gap={6}>
        {links.map((link) => (
          <CitationChip
            key={link.href}
            mode={mode}
            link={link}
            number={link.number}
            fontSize={fontSize}
          />
        ))}
      </HorizontalStrip>
    </div>
  );
}

function CitationChip({
  mode,
  link,
  number,
  fontSize
}: {
  mode: ThemeMode;
  link: {
    href: string;
    target: CitationOpenTarget;
    domain: string;
    title: string | null;
    snippet: string | null;
  };
  number: number;
  fontSize: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [hovering, setHovering] = useState(false);
  const anchorRef = useRef<HTMLAnchorElement>(null);
  const hasCard = link.title !== null || link.snippet !== null;

  const open = (event: MouseEvent): void => openCitationSource(event, link.target);

  return (
    <div role="listitem" style={{ flexShrink: 0 }}>
      <a
        ref={anchorRef}
        href={link.href}
        target="_blank"
        rel="noreferrer noopener"
        aria-label={uiText("chat.citations.openSource", { domain: link.domain })}
        title={hasCard ? link.domain : link.href}
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
        onClick={open}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 8px",
          lineHeight: 1,
          borderRadius: radii.pill,
          background: withAlpha(palette.panelBackground, hovering ? 0.4 : 0.22),
          border: `0.8px solid ${
            hovering ? withAlpha(palette.accentFill, 0.45) : withAlpha(palette.borderSoft, 0.4)
          }`,
          textDecoration: "none"
        }}
      >
        <CitationBadge mode={mode} number={number} fontSize={fontSize} />
        <span aria-hidden="true" style={{ color: palette.inkMuted, flexShrink: 0 }}>
          <PhosphorGlyph
            id={link.target.kind === "managedPath" ? "file-text" : "globe"}
            size={iconSizes.tiny}
          />
        </span>
        <span
          style={{
            fontFamily: fontStacks.chrome,
            fontSize: chatSize(fontSize, -4, typeScale.sectionLabel, typeScale.caption),
            fontWeight: weights.medium,
            color: hovering ? palette.accent : palette.inkSecondary,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            maxWidth: 180
          }}
        >
          {link.domain}
        </span>
      </a>
      {hovering && hasCard && anchorRef.current
        ? createPortal(
            <div
              role="tooltip"
              style={{
                position: "fixed",
                ...cardPosition(anchorRef.current.getBoundingClientRect()),
                zIndex: layers.popover,
                width: CARD_WIDTH,
                padding: 12,
                borderRadius: radii.control,
                background: palette.panelBackground,
                border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
                boxShadow: elevation("overlay"),
                display: "flex",
                flexDirection: "column",
                gap: 6
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span
                  style={{
                    fontFamily: "ui-monospace, monospace",
                    ...sizeStyle("caption", "semibold"),
                    color: palette.accent
                  }}
                >
                  {number}
                </span>
                <span style={{ ...sizeStyle("caption", "medium"), color: palette.inkMuted }}>
                  {link.domain}
                </span>
              </div>
              {link.title ? (
                <span
                  style={{ ...sizeStyle("body", "semibold"), color: palette.ink, lineHeight: 1.4 }}
                >
                  {link.title}
                </span>
              ) : null}
              {link.snippet ? (
                <span
                  style={{
                    ...sizeStyle("bodySmall"),
                    color: palette.inkSecondary,
                    lineHeight: 1.45,
                    display: "-webkit-box",
                    WebkitLineClamp: 4,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden"
                  }}
                >
                  {link.snippet}
                </span>
              ) : null}
              <span
                style={{
                  fontFamily: "ui-monospace, monospace",
                  ...sizeStyle("badge"),
                  color: palette.inkMuted,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  display: "-webkit-box",
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: "vertical"
                }}
              >
                {link.href}
              </span>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

/** Width of the source hover card (px). @provenance design */
const CARD_WIDTH = 280;

/** Fixed position below the chip, kept inside the window. The strip's fade mask clips in-tree children, so the card lives on `body`. */
function cardPosition(anchor: DOMRect): { top: number; left: number } {
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - CARD_WIDTH - 8));
  return { top: anchor.bottom + 6, left };
}
