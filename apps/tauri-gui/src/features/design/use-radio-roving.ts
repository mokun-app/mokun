/**
 * Roving focus for a radiogroup made of buttons with `role="radio"`: one Tab
 * stop (the checked radio, else the first), arrow keys / Home / End move
 * between radios. `selectOnMove` also picks the radio that takes focus (a
 * short group); without it only the focus moves and Space / Return picks (a
 * long grid, where every arrow press would otherwise change the choice).
 */

import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";

const STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1
};

export function radioTarget(index: number, count: number, key: string): number | null {
  if (count === 0) return null;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const step = STEPS[key];
  if (step === undefined) return null;
  return index < 0 ? 0 : (index + step + count) % count;
}

export function useRadioRoving<T extends HTMLElement>(
  selectOnMove: boolean
): { ref: RefObject<T | null>; onKeyDown: (event: KeyboardEvent<T>) => void } {
  const ref = useRef<T | null>(null);
  const radios = (): HTMLElement[] =>
    Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="radio"]:not(:disabled)') ?? []);
  // After every render: the checked radio (else the first) is the group's Tab stop.
  useEffect(() => {
    const all = radios();
    const stop = all.find((radio) => radio.getAttribute("aria-checked") === "true") ?? all[0];
    for (const radio of all) radio.tabIndex = radio === stop ? 0 : -1;
  });
  const onKeyDown = (event: KeyboardEvent<T>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const all = radios();
    const current = all.indexOf(
      (event.target as HTMLElement).closest<HTMLElement>('[role="radio"]')!
    );
    const next = radioTarget(current, all.length, event.key);
    if (next === null || current < 0) return;
    event.preventDefault();
    const radio = all[next]!;
    radio.focus();
    if (selectOnMove) radio.click();
  };
  return { ref, onKeyDown };
}
