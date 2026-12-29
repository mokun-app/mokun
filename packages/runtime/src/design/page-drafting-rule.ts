/**
 * How a page is drafted. A model that composes the page in its thinking writes it twice, and the preview
 * stays empty meanwhile. One sentence saying so did not change that; the four points do.
 *
 * Told once per surface, always before the first write: a design project carries it in its workspace summary
 * (`chat/chat-workspace-summary.ts`), a plain chat gets it with the craft of the page it asks for
 * (`get_artifact_craft`).
 */
export const PAGE_DRAFTING_RULE = `Design on the page, not in your head. The preview shows every write, and the render check and a screenshot tell you more than any calculation.
- Decide the direction in a few lines, then write. Never compose markup, styles or scripts in your thinking: what you would draft there goes straight into the file.
- Write the page in parts: head, tokens and the first screen or slide first, then one section, screen or slide per call. The first part is on the page before you plan the last one.
- Do not work out text widths, line breaks, contrast or positions by hand: write, look at the screenshot, correct what is wrong.
- Read only the guide files the next step needs, several in one call.`;
