/**
 * How much of the titlebar the centered mode switch and the trailing cluster
 * may show. The switch is centered on the window, so a narrow window makes it
 * meet the trailing cluster; the chrome sheds labels one step at a time
 * (0 full, 1 companion switch icon-only, 2 mode switch icon-only), measuring
 * after each step. The measurement restarts whenever the width or content
 * changes, so a widened window gets its labels back.
 */

import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export type TitlebarFit = 0 | 1 | 2;

/** Air kept between the centered switch and either cluster.
 * @provenance design */
const CLEARANCE = 8;

/** Last shedding step: both switches icon-only.
 * @provenance design */
const MAX_FIT: TitlebarFit = 2;

function collides(root: HTMLElement): boolean {
  const middle = root.querySelector<HTMLElement>("[data-mode-switch]")?.getBoundingClientRect();
  if (!middle || middle.width === 0) return false;
  const leading = root.querySelector<HTMLElement>("[data-chrome-leading]")?.getBoundingClientRect();
  const trailing = root
    .querySelector<HTMLElement>("[data-chrome-trailing]")
    ?.getBoundingClientRect();
  return (
    (leading !== undefined && leading.width > 0 && leading.right + CLEARANCE > middle.left) ||
    (trailing !== undefined && trailing.width > 0 && middle.right + CLEARANCE > trailing.left)
  );
}

export function useTitlebarFit(contentKey: string): {
  rootRef: RefObject<HTMLDivElement | null>;
  fit: TitlebarFit;
} {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [state, setState] = useState<{ key: string; fit: TitlebarFit }>({ key: "", fit: 0 });
  const key = `${width}|${contentKey}`;
  const fit = state.key === key ? state.fit : 0;

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(root.clientWidth));
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root && fit < MAX_FIT && collides(root)) {
      setState({ key, fit: (fit + 1) as TitlebarFit });
    }
  });
  return { rootRef, fit };
}
