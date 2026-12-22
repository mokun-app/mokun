// The last bars of every Short: name, what it costs, where to get it. The scene's own cup
// stands above it, so there is no cut to a slate.
import { C, E, P, el, offset, put, spring } from "./kit.js";

export const END_CUP = { x: 540, y: 778, size: 8 };

export function endCard(parent, line = "Free and open source.") {
  const word = el(parent, "end__word");
  word.innerHTML = `<img src="/marketing/promo-video/brand/wordmark.svg" style="width:100%;display:block">`;
  const text = el(parent, "end__line", { color: C.ink }, line);
  const url = el(parent, "end__url", {}, "mokun.app");
  for (const node of [word, text, url]) node.dataset.safe = "end card";
  return (b, at, outAt) => {
    const out = (i) => P(b, outAt + i * 0.08, 0.5, E.in);
    const up = (i) => P(b, at + i * 0.3, 0.9, E.expo);
    const seen = (i) => (b > at + i * 0.3 && out(i) < 1 ? Math.min(1, up(i) * 3) : 0);
    put(word, { y: (1 - up(0)) * 70 + out(0) * 260, o: seen(0) * (1 - out(0)) });
    put(text, { y: (1 - up(1)) * 60 + out(1) * 260, o: seen(1) * (1 - out(1)) });
    put(url, { y: out(2) * 260, s: 0.7 + 0.3 * spring(b, at + 0.6), o: seen(2) * (1 - out(2)) });
    offset(url, P(b, at + 0.8, 0.6, E.expo));
  };
}
