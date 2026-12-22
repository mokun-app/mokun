import { trimEnds, trimTrailing } from "../utils/char-trim.js";

/** The ASCII slug of a name, empty when it has no ASCII letter or digit. */
export function slugBase(name: string): string {
  return trimTrailing(
    trimEnds(
      name
        .normalize("NFKD")
        // Decomposed accents are marks, not word breaks: "é" keeps its "e" in the word.
        .replace(/\p{M}+/gu, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-"),
      "-"
    ).slice(0, 60),
    "-"
  );
}

/**
 * CSS identifiers for names taken from a Figma file (style, variable and mode
 * names): ASCII letters and digits joined by `-`, unique within one registry.
 * A name without ASCII letters or digits (any script) gets `<fallback>-<n>` —
 * the name itself stays the label beside the identifier.
 */
export class SlugRegistry {
  private readonly taken = new Set<string>();
  private readonly counters = new Map<string, number>();

  take(name: string, fallback: string): string {
    const base = slugBase(name) || this.next(fallback);
    let slug = base;
    for (let n = 2; this.taken.has(slug); n += 1) slug = `${base}-${n}`;
    this.taken.add(slug);
    return slug;
  }

  private next(fallback: string): string {
    const n = (this.counters.get(fallback) ?? 0) + 1;
    this.counters.set(fallback, n);
    return `${fallback}-${n}`;
  }
}
