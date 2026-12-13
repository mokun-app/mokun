/**
 * The model's OWN words in assistant text: what remains once quoted material
 * is removed.
 *
 * ## Audience contract (AGENTS.md)
 *
 * A harness gate that reads **assistant** answer/turn text (leaked tool-call
 * markup, narrated tool identifiers, …) runs it through {@link stripQuotedText}
 * first: an answer that describes a screenshot ("the user asked: 'create a 5
 * slide presentation'") or cites a request must never hijack a finished turn
 * into building that artifact for real.
 *
 * Gates decide from structure — the submit snapshot, writes, tool results,
 * trailing punctuation, exact identifiers — never from first-person phrases:
 * there are no EN/DE self-intent phrase tables, so the same answer gets the
 * same decision in every language.
 *
 * Compliance inventory: `assistant-self-intent.inventory.test.ts`.
 */

/** Quote pairs of every script: “” „“ ‚‘ «» ‹› 「」 『』 〝〞 and fullwidth ＂. */
const QUOTED_SPANS = [
  /"[^"\n]{3,400}"/g,
  /[“„][^“”„\n]{3,400}[”“]/g,
  /[«»][^«»\n]{3,400}[»«]/g,
  /[‹›][^‹›\n]{3,400}[›‹]/g,
  /「[^「」\n]{1,400}」/g,
  /『[^『』\n]{1,400}』/g,
  /〝[^〝〞\n]{1,400}〞/g,
  /＂[^＂\n]{1,400}＂/g
];

/**
 * Remove content the model is reproducing rather than saying itself: fenced
 * code blocks, markdown blockquotes and quoted spans in any script's quote
 * marks. Quoted material is by definition not the model's own plan.
 */
export function stripQuotedText(text: string): string {
  let own = text.replace(/```[\s\S]*?```/g, " ").replace(/^\s*>.*$/gm, " ");
  for (const span of QUOTED_SPANS) own = own.replace(span, " ");
  return own;
}
