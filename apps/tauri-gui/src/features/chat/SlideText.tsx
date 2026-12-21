import type { CSSProperties, JSX, ReactNode } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { canSlide, glide, holdWidth, slideIn, slideOut } from "./slide-motion.js";
import { slideKeep, slideTokens, type SlideSegment, type SlideToken } from "./slide-plan.js";

interface Tok extends SlideToken {
  key: number;
  /** Where a leaving token stays drawn, in the line's own box. */
  gone?: { left: number; top: number };
}

interface Plan {
  gone: number[];
  fresh: number[];
  /** Viewport x of every token that stays, before the change. */
  before: Map<number, number>;
  width: number;
}

interface State {
  toks: Tok[];
  nextKey: number;
  text: string;
  plan: Plan | null;
  /** `live` while the line shimmers, `fade` while the shimmer dims out, none otherwise. */
  shimmer: "live" | "fade" | null;
  wasLive: boolean;
  /** Word spans carry the line only while a change plays; at rest it is plain text again. */
  busy: boolean;
}

export interface SlideTextProps {
  segments: readonly SlideSegment[];
  /** Words equal at both ends stay put; false swaps the whole line (a live line that settles). */
  keep: boolean;
  /** The line says what is happening now: the highlight sweeps it. */
  live?: boolean;
  /** A shorter line keeps its old width until the leaving words are gone. */
  holdWidth?: boolean;
  style?: CSSProperties;
  dataRole?: string;
  /** At rest, each segment is its own span (`turn-chip` / `turn-chip-failed`). */
  chips?: boolean;
}

const joined = (tokens: readonly SlideToken[]): string => tokens.map((t) => t.text).join("");

function initial(tokens: SlideToken[], live: boolean): State {
  return {
    toks: tokens.map((token, key) => ({ ...token, key })),
    nextKey: tokens.length,
    text: joined(tokens),
    plan: null,
    shimmer: live ? "live" : null,
    wasLive: live,
    busy: false
  };
}

function withColor(tok: Tok, color: string | undefined): Tok {
  const { color: _previous, ...rest } = tok;
  return color === undefined ? rest : { ...rest, color };
}

function recolor(toks: Tok[], tokens: SlideToken[]): Tok[] {
  let index = 0;
  return toks.map((tok) => (tok.gone ? tok : withColor(tok, tokens[index++]?.color)));
}

/** Rectangles of the live tokens: from their spans while a change plays, else from ranges over the text. */
function tokenRects(
  slot: HTMLElement,
  live: Tok[],
  busy: boolean,
  els: Map<number, HTMLElement>
): Map<number, DOMRect> {
  const rects = new Map<number, DOMRect>();
  if (busy) {
    for (const tok of live) {
      const rect = els.get(tok.key)?.getBoundingClientRect();
      if (rect) rects.set(tok.key, rect);
    }
    return rects;
  }
  const nodes: { node: Text; start: number }[] = [];
  const walker = document.createTreeWalker(slot, NodeFilter.SHOW_TEXT);
  let total = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node: node as Text, start: total });
    total += node.textContent?.length ?? 0;
  }
  const at = (offset: number, end: boolean): { node: Text; local: number } | null => {
    const hit = nodes.find(
      (n) =>
        (end ? offset <= n.start + n.node.length : offset < n.start + n.node.length) &&
        offset >= n.start
    );
    return hit ? { node: hit.node, local: offset - hit.start } : null;
  };
  let offset = 0;
  for (const tok of live) {
    const from = at(offset, false);
    const to = at(offset + tok.text.length, true);
    offset += tok.text.length;
    if (!from || !to) continue;
    const range = document.createRange();
    range.setStart(from.node, from.local);
    range.setEnd(to.node, to.local);
    rects.set(tok.key, range.getBoundingClientRect());
  }
  return rects;
}

/** Swaps the middle of the line: the tokens between the kept head and tail leave, the new ones arrive. */
function advance(
  state: State,
  tokens: SlideToken[],
  keep: boolean,
  slot: HTMLElement,
  els: Map<number, HTMLElement>
): State {
  const rects = tokenRects(
    slot,
    state.toks.filter((tok) => !tok.gone),
    state.busy,
    els
  );
  const live = state.toks.filter((tok) => !tok.gone);
  const { head, tail } = slideKeep(
    live.map((tok) => tok.text),
    tokens.map((token) => token.text),
    keep
  );
  const box = slot.getBoundingClientRect();
  const before = new Map<number, number>();
  const gone: number[] = [];
  let nextKey = state.nextKey;
  const fresh = tokens
    .slice(head, tokens.length - tail)
    .map((token) => ({ ...token, key: nextKey++ }));
  const suffixes = tokens.slice(tokens.length - tail);
  const out: Tok[] = [];
  let index = 0;
  let inserted = false;
  const insertFresh = (): void => {
    if (!inserted) out.push(...fresh);
    inserted = true;
  };
  for (const tok of state.toks) {
    if (tok.gone) {
      out.push(tok);
      continue;
    }
    const at = index++;
    const rect = rects.get(tok.key);
    if (at >= head && at < live.length - tail) {
      gone.push(tok.key);
      out.push({
        ...tok,
        gone: {
          left: (rect?.left ?? box.left) - box.left - slot.clientLeft,
          top: (rect?.top ?? box.top) - box.top - slot.clientTop
        }
      });
      continue;
    }
    if (at >= live.length - tail) insertFresh();
    if (rect) before.set(tok.key, rect.left);
    const color = (at < head ? tokens[at] : suffixes[at - (live.length - tail)])?.color;
    out.push(withColor(tok, color));
  }
  insertFresh();
  return {
    ...state,
    toks: out,
    nextKey,
    text: joined(tokens),
    busy: true,
    plan: { gone, fresh: fresh.map((tok) => tok.key), before, width: box.width }
  };
}

/** Called in render: the shimmer's phase follows `live`, dimming out instead of cutting off. */
function withShimmer(state: State, live: boolean): State {
  if (live === state.wasLive) return state;
  return { ...state, wasLive: live, shimmer: live ? "live" : "fade" };
}

/** Starts every animation of a change; resolves when all of them are over. */
function play(
  line: HTMLElement,
  plan: Plan,
  els: Map<number, HTMLElement>,
  drop: (key: number) => void,
  hold: boolean
): { width: Animation | null; over: Promise<unknown> } {
  for (const key of plan.gone) {
    const el = els.get(key);
    if (el) slideOut(el, () => drop(key));
    else drop(key);
  }
  for (const key of plan.fresh) {
    const el = els.get(key);
    if (el) slideIn(el);
  }
  for (const [key, left] of plan.before) {
    const el = els.get(key);
    const dx = el ? left - el.getBoundingClientRect().left : 0;
    if (el && Math.abs(dx) > 0.5) glide(el, dx);
  }
  const width = line.getBoundingClientRect().width;
  const shrink = hold && width < plan.width - 0.5 ? holdWidth(line, plan.width, width) : null;
  const running = line
    .getAnimations({ subtree: true })
    .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity);
  return {
    width: shrink,
    over: Promise.allSettled(running.map((animation) => animation.finished))
  };
}

function atRest(segments: readonly SlideSegment[], chips: boolean): ReactNode {
  if (!chips) return segments.map((segment) => segment.text).join("");
  return segments.map((segment, index) => (
    <span
      key={index}
      data-role={segment.color ? "turn-chip-failed" : "turn-chip"}
      {...(segment.color ? { style: { color: segment.color } } : {})}
    >
      {segment.text}
    </span>
  ));
}

export function SlideText(props: SlideTextProps): JSX.Element {
  const tokens = slideTokens(props.segments);
  const slot = useRef<HTMLSpanElement>(null);
  const els = useRef(new Map<number, HTMLElement>());
  const widthAnimation = useRef<Animation | null>(null);
  const [state, setState] = useState(() => initial(tokens, props.live === true));
  if (state.wasLive !== (props.live === true)) setState(withShimmer(state, props.live === true));
  else if (joined(tokens) !== state.text && slot.current) {
    setState(advance(state, tokens, props.keep, slot.current, els.current));
  } else if (
    state.toks.filter((tok) => !tok.gone).some((tok, i) => tok.color !== tokens[i]?.color)
  ) {
    setState({ ...state, toks: recolor(state.toks, tokens) });
  }

  const { plan } = state;
  useLayoutEffect(() => {
    const line = slot.current;
    if (!plan || !line) return;
    const rest = (now: State): State =>
      now.plan === plan ? { ...now, busy: false, toks: now.toks.filter((tok) => !tok.gone) } : now;
    if (!canSlide(line)) {
      setState(rest);
      return;
    }
    widthAnimation.current?.cancel();
    const drop = (key: number): void =>
      setState((now) => ({ ...now, toks: now.toks.filter((tok) => tok.key !== key) }));
    const started = play(line, plan, els.current, drop, props.holdWidth === true);
    widthAnimation.current = started.width;
    void started.over.then(() => setState(rest));
  }, [plan, props.holdWidth]);

  return (
    <span
      ref={slot}
      className="cx-slide-line"
      data-role={props.dataRole}
      {...(state.shimmer ? { "data-shimmer": state.shimmer } : {})}
      style={props.style}
      onTransitionEnd={(event) => {
        if (event.target === event.currentTarget && event.propertyName === "--cx-lo") {
          setState((now) => (now.shimmer === "fade" ? { ...now, shimmer: null } : now));
        }
      }}
    >
      {state.busy
        ? state.toks.map((tok) => (
            <span
              key={tok.key}
              ref={(el) => {
                if (el) els.current.set(tok.key, el);
                else els.current.delete(tok.key);
              }}
              className="cx-slide-tok"
              {...(tok.gone ? { "aria-hidden": true } : {})}
              style={{
                ...(tok.color ? { color: tok.color } : {}),
                ...(tok.gone ? { position: "absolute", margin: 0, ...tok.gone } : {})
              }}
            >
              {tok.text}
            </span>
          ))
        : atRest(props.segments, props.chips === true)}
    </span>
  );
}
