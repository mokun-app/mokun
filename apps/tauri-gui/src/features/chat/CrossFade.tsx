import type { CSSProperties, JSX, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motionDuration } from "../../ui/theme/tokens.js";

/**
 * A slot whose content is replaced in place: what arrives fades in while what left fades out over
 * it, in the slot's own box. `id` says when the content really changes (a text that only changes
 * its digits keeps its id and is updated in place). The container must be positioned: the leaving
 * copy is pinned to it. Nothing animates on mount.
 */
export function CrossFade({
  id,
  duration = "quick",
  ghostStyle,
  children
}: {
  id: string;
  duration?: "quick" | "standard";
  /** Where the leaving copy sits in the container; the whole box by default. */
  ghostStyle?: CSSProperties;
  children: ReactNode;
}): JSX.Element {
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
