import type { JSX, ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motionDuration } from "../../ui/theme/tokens.js";

/** A change of height needs no motion where the user asks for none. */
export function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/**
 * Opens and folds its body by height and opacity (`standard`). The body is mounted for the open and
 * for the close, then leaves the DOM; while it closes it is `inert`, so it is never focusable or
 * read. A body that is open on mount appears at once: rows inside do not replay an entrance.
 */
export function Reveal({
  open,
  children
}: {
  open: boolean;
  children: ReactNode;
}): JSX.Element | null {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  const [settled, setSettled] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  if (open && !mounted) setMounted(true);

  useLayoutEffect(() => {
    const atMount = first.current;
    first.current = false;
    if (atMount && open) return;
    if (!open) {
      setShown(false);
      return;
    }
    if (!mounted) return;
    if (prefersReducedMotion()) {
      setShown(true);
      return;
    }
    setSettled(false);
    // One frame at 0fr so the grid row has a start to grow from.
    rootRef.current?.getBoundingClientRect();
    setShown(true);
  }, [open, mounted]);

  const done = (): void => {
    setSettled(true);
    if (!open) setMounted(false);
  };

  useEffect(() => {
    if (!mounted) return;
    if (!open && prefersReducedMotion()) {
      done();
      return;
    }
    // transitionend never comes when the browser cannot animate grid rows; the fade length bounds it.
    const timer = window.setTimeout(done, motionDuration.fade);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  if (!mounted) return null;
  return (
    <div
      ref={rootRef}
      className="cx-reveal"
      // The one column is as wide as the box: the implicit track would grow to the longest line.
      style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
      data-open={shown}
      data-clip={!settled || !open}
      {...(open ? {} : { inert: true, "aria-hidden": true })}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "grid-template-rows") {
          done();
        }
      }}
    >
      <div className="cx-reveal-body">{children}</div>
    </div>
  );
}
