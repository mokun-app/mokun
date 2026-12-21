import { MOTION_SLIDE } from "../../ui/theme/motion.generated.js";

const curve = (points: readonly number[]): string => `cubic-bezier(${points.join(",")})`;
const OUT_EASE = curve(MOTION_SLIDE.out.curve);
const IN_EASE = curve(MOTION_SLIDE.in.curve);
const REST: Keyframe = { opacity: 1, transform: "none", filter: "blur(0px)" };

/** The longest share of the slide a shorter line holds its old width: the leaving words need room. @provenance design */
const HOLD_CAP = 0.85;
/** A glyph is smaller than a word: it also shrinks a little while it moves. @provenance design */
const GLYPH_SCALE = 0.9;

export interface SlideOptions {
  /** Icons and glyphs shrink a little while they move. */
  glyph?: boolean;
}

/** True when the page can animate at all: not under reduced motion, and the engine knows WAAPI. */
export function canSlide(el: Element): boolean {
  if (typeof (el as HTMLElement).animate !== "function") return false;
  return !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Stops every running animation of the element and keeps what it shows: a new change continues from there. */
export function freeze(el: Element): void {
  for (const animation of el.getAnimations()) {
    try {
      animation.commitStyles();
    } catch {
      // not rendered: nothing to keep
    }
    animation.cancel();
  }
}

const scaleOf = (options: SlideOptions): string => (options.glyph ? ` scale(${GLYPH_SCALE})` : "");

/** The leaving part lifts, blurs and fades where it stands; `done` runs when it is gone. */
export function slideOut(el: HTMLElement, done: () => void, options: SlideOptions = {}): void {
  freeze(el);
  const { out } = MOTION_SLIDE;
  const animation = el.animate(
    [
      {
        opacity: 0,
        transform: `translateY(${-out.lift}px)${scaleOf(options)}`,
        filter: `blur(${out.blur}px)`
      }
    ],
    { duration: out.durationMs, easing: OUT_EASE, fill: "forwards" }
  );
  animation.onfinish = done;
}

/** The arriving part waits for the leaving one, then rises from below out of a blur. */
export function slideIn(el: HTMLElement, options: SlideOptions = {}): void {
  const { in: arrive } = MOTION_SLIDE;
  el.animate(
    [
      {
        opacity: 0,
        transform: `translateY(${arrive.drop}px)${scaleOf(options)}`,
        filter: `blur(${arrive.blur}px)`
      },
      REST
    ],
    { duration: arrive.durationMs, delay: arrive.delayMs, easing: IN_EASE, fill: "backwards" }
  );
}

/** A part that stayed but moved sideways travels from where it was drawn to its new place. */
export function glide(el: HTMLElement, dx: number): void {
  el.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], {
    duration: MOTION_SLIDE.in.durationMs,
    easing: IN_EASE,
    composite: "add"
  });
}

/** A shorter line keeps its old width until the leaving words have faded, then eases to the new one. */
export function holdWidth(el: HTMLElement, from: number, to: number): Animation {
  const total = MOTION_SLIDE.in.durationMs + MOTION_SLIDE.in.delayMs;
  const hold = Math.min(HOLD_CAP, MOTION_SLIDE.out.durationMs / total);
  return el.animate(
    [
      { width: `${from}px` },
      { width: `${from}px`, offset: hold, easing: "ease-in-out" },
      { width: `${to}px` }
    ],
    { duration: total }
  );
}
