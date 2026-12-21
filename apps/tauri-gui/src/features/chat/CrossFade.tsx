import type { CSSProperties, JSX, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motionDuration } from "../../ui/theme/tokens.js";
import { canSlide, slideIn, slideOut } from "./slide-motion.js";
import { SlideText, type SlideTextProps } from "./SlideText.js";

interface SlotProps {
  /** Says when the content really changes (a text that only changes its digits keeps its id). */
  id: string;
  children: ReactNode;
}

export interface FadeProps extends SlotProps {
  motion?: "fade";
  duration?: "quick" | "standard";
  /** Where the leaving copy sits in the container; the whole box by default. */
  ghostStyle?: CSSProperties;
}

export interface SlideProps extends SlotProps {
  motion: "slide";
  /** Icons and glyphs shrink a little while they move. */
  glyph?: boolean;
}

export type CrossFadeProps = FadeProps | SlideProps | ({ motion: "slide-text" } & SlideTextProps);

/**
 * A slot whose content is replaced in place, in the slot's own box; the owner of every such swap.
 * `fade` (default): what arrives fades in while what left fades out over it. `slide`: the old
 * content lifts and blurs away, the new one rises in after it (`contracts/motion.json`, `slide`).
 * `slide-text`: a line of words where those equal at both ends stay put and only the middle is
 * replaced. A `fade` or `slide` container must be positioned: the leaving copy is pinned to it.
 * Nothing animates on mount.
 */
export function CrossFade(props: CrossFadeProps): JSX.Element {
  if (props.motion === "slide-text") return <SlideText {...props} />;
  if (props.motion === "slide") return <SlideSwap {...props} />;
  return <FadeSwap {...props} />;
}

function FadeSwap({ id, duration = "quick", ghostStyle, children }: FadeProps): JSX.Element {
  const previous = useRef<{ id: string; node: ReactNode }>({ id, node: children });
  const [lastId, setLastId] = useState(id);
  const [leaving, setLeaving] = useState<{ id: string; node: ReactNode } | null>(null);
  if (lastId !== id) {
    setLastId(id);
    setLeaving(previous.current);
  }
  useLayoutEffect(() => {
    previous.current = { id, node: children };
  });
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), motionDuration[duration]);
    return () => window.clearTimeout(timer);
  }, [leaving, duration]);
  const vars = { "--cx-xfade": `var(--mokun-motion-${duration})` } as CSSProperties;
  return (
    <>
      {leaving ? (
        <span
          key={`out-${leaving.id}`}
          aria-hidden="true"
          className="cx-xfade-out"
          style={{ position: "absolute", inset: 0, ...vars, ...ghostStyle }}
        >
          {leaving.node}
        </span>
      ) : null}
      <span key={id} {...(leaving ? { className: "cx-xfade-in", style: vars } : {})}>
        {children}
      </span>
    </>
  );
}

const GHOST: CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  pointerEvents: "none"
};

interface Item {
  key: number;
  id: string;
  /** The content as it was when the item left; the current item always shows the latest children. */
  node: ReactNode;
  gone: boolean;
}

/** Each content is one element for its whole life, so a change mid-slide continues from where it is. */
function SlideSwap({ id, glyph, children }: SlideProps): JSX.Element {
  const [items, setItems] = useState<Item[]>([{ key: 0, id, node: children, gone: false }]);
  const latest = useRef<ReactNode>(children);
  const els = useRef(new Map<number, HTMLElement>());
  const current = items.find((item) => !item.gone);
  if (current && current.id !== id) {
    setItems([
      ...items.map((item) => (item.gone ? item : { ...item, node: latest.current, gone: true })),
      { key: Math.max(...items.map((item) => item.key)) + 1, id, node: children, gone: false }
    ]);
  }
  useLayoutEffect(() => {
    latest.current = children;
  });
  const signature = items.map((item) => `${item.gone ? "out" : "in"}${item.key}`).join(" ");
  const started = useRef(new Set<string>(["in0"]));
  useLayoutEffect(() => {
    const drop = (key: number): void => setItems((now) => now.filter((item) => item.key !== key));
    for (const item of items) {
      const el = els.current.get(item.key);
      const phase = `${item.gone ? "out" : "in"}${item.key}`;
      if (!el || started.current.has(phase)) continue;
      started.current.add(phase);
      if (!canSlide(el)) {
        if (item.gone) drop(item.key);
      } else if (item.gone) slideOut(el, () => drop(item.key), { glyph: glyph === true });
      else slideIn(el, { glyph: glyph === true });
    }
  }, [signature]);
  return (
    <>
      {items.map((item) => (
        <span
          key={item.key}
          ref={(el) => {
            if (el) els.current.set(item.key, el);
            else els.current.delete(item.key);
          }}
          {...(item.gone ? { "aria-hidden": true } : {})}
          style={item.gone ? GHOST : undefined}
        >
          {item.gone ? item.node : children}
        </span>
      ))}
    </>
  );
}
