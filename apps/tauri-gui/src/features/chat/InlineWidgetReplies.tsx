/**
 * The answering half of an inline widget (`InlineWidget.tsx`): clickable item
 * frames and follow-up reply buttons. A click hands the target to the card's
 * port; the runtime sends the stored text (`chooseInlineWidgetReply`).
 */

import { CheckBadge } from "../../ui/primitives/CheckBadge.js";
import type { CSSProperties, JSX, ReactNode } from "react";
import type { InlineWidgetChoiceView, InlineWidgetItem } from "../../domain/presentation.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, type ThemeMode, iconSizes } from "../../ui/theme/tokens.js";

/** The chat pane's port for answering widgets (`app/inline-widget-actions.ts`). */
export interface InlineWidgetActions {
  /** Resolves to an error text, or null once the runtime took the reply. */
  choose: (messageId: string, target: InlineWidgetChoiceView) => Promise<string | null>;
}

/** How a widget answers: the chosen target (stored or in flight) and the click. */
export interface ReplyPort {
  answered: InlineWidgetChoiceView | null;
  choose: ((target: InlineWidgetChoiceView) => void) | null;
}

export function sameChoice(a: InlineWidgetChoiceView | null, b: InlineWidgetChoiceView): boolean {
  return a !== null && a.item === b.item && a.reply === b.reply;
}

/**
 * An item's frame: a button when the item carries a reply (its text is the
 * tooltip — what a click sends), else a plain box. Answered widgets dim every
 * target but the chosen one.
 */
export function ItemFrame({
  mode,
  item,
  index,
  port,
  style,
  children
}: {
  mode: ThemeMode;
  item: InlineWidgetItem;
  index: number;
  port: ReplyPort;
  style: CSSProperties;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  // A stored answer draws even where nothing can answer (read-only views).
  if (!item.reply || (!port.choose && port.answered === null)) {
    return <div style={style}>{children}</div>;
  }
  const target = { item: index };
  const chosen = sameChoice(port.answered, target);
  const inert = !port.choose;
  return (
    <button
      type="button"
      title={item.reply}
      aria-pressed={chosen}
      disabled={inert}
      onClick={() => port.choose?.(target)}
      style={{
        ...style,
        display: "flex",
        gap: 8,
        alignItems: "flex-start",
        width: "100%",
        textAlign: "start",
        font: "inherit",
        color: "inherit",
        background: "transparent",
        cursor: "default",
        opacity: inert && !chosen ? 0.55 : 1,
        ...(chosen ? { borderColor: palette.accentFill } : {})
      }}
    >
      <span style={{ flex: 1, minWidth: 0, display: "flex", gap: 8 }}>{children}</span>
      {chosen ? <CheckBadge mode={mode} size={14} /> : null}
    </button>
  );
}

export function Replies({
  mode,
  replies,
  port
}: {
  mode: ThemeMode;
  replies: readonly string[];
  port: ReplyPort;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
      {replies.map((reply, index) => {
        const target = { reply: index };
        const chosen = sameChoice(port.answered, target);
        return (
          <Button
            key={index}
            mode={mode}
            size="compact"
            variant={chosen ? "primary" : "secondary"}
            aria-pressed={chosen}
            disabled={!port.choose || port.answered !== null}
            onClick={() => port.choose?.(target)}
            style={{ maxWidth: "100%", whiteSpace: "normal", textAlign: "start" }}
          >
            {chosen ? <PhosphorGlyph id="check" size={iconSizes.tiny} /> : null}
            <span style={chosen ? undefined : { color: palette.ink }}>{reply}</span>
          </Button>
        );
      })}
    </div>
  );
}
