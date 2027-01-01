/** The card and the rows every list of Skills → Plugins is made of. */

import { Children, useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { IconTile } from "../../ui/primitives/ToolbarButton.js";
import {
  inkStyle,
  opacity,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

const ONE_LINE = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

/** Rows built at once: more than a tall window shows, few enough to follow typing. @provenance design */
const ROW_STEP = 60;

/** How many of `total` rows to build: one step, and one more whenever the returned end mark comes near. */
function useRowsInReach(total: number) {
  const endMark = useRef<HTMLLIElement | null>(null);
  const [shown, setShown] = useState(
    typeof IntersectionObserver === "undefined" ? Infinity : ROW_STEP
  );
  useEffect(() => {
    const element = endMark.current;
    if (shown >= total || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setShown(shown + ROW_STEP);
      },
      { rootMargin: "800px 0px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [shown, total]);
  return { endMark, shown };
}

/** The card around a list of plugins. */
export function PluginRows({
  mode,
  label,
  children
}: {
  mode: ThemeMode;
  label: string;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  const rows = Children.toArray(children);
  const { endMark, shown } = useRowsInReach(rows.length);
  const line = `1px solid ${withAlpha(palette.borderSoft, opacity.nearSolid)}`;
  return (
    <ul
      aria-label={label}
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        borderRadius: radii.card,
        background: palette.panelBackground,
        border: line
      }}
    >
      {rows.slice(0, shown).map((child, index) => (
        <li key={index} style={index > 0 ? { borderTop: line } : undefined}>
          {child}
        </li>
      ))}
      {shown < rows.length ? <li ref={endMark} aria-hidden /> : null}
    </ul>
  );
}

export function PluginRow({
  mode,
  title,
  tag,
  detail,
  children
}: {
  mode: ThemeMode;
  title: string;
  tag?: string;
  detail?: string | undefined;
  children?: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px" }}>
      <IconTile mode={mode} glyph="puzzle-piece" />
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 2 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 6, minWidth: 0 }}>
          <strong style={{ ...inkStyle(palette.ink, "body", "semibold"), ...ONE_LINE }}>
            {title}
          </strong>
          {tag ? (
            <span style={{ ...inkStyle(palette.inkMuted, "bodySmall"), ...ONE_LINE }}>{tag}</span>
          ) : null}
        </div>
        {detail ? (
          <span
            title={detail}
            style={{ ...inkStyle(palette.inkSecondary, "bodySmall"), ...ONE_LINE }}
          >
            {detail}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  );
}
