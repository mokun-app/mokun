/**
 * Which stack becomes a font role's default. A page may map several families to one role; the
 * default is the stack that styles the page: the one most rules use, a page-level rule (`html`,
 * `body`) breaking a tie, then the one seen first. The Tailwind port's reset block
 * (`data-tailwind-port`) only sets the base font of a page that has no other rule for the role.
 */

import { splitTopLevel } from "./design-pack-css.mjs";

const PAGE_SELECTOR = /^(?:html|body|:root|:host|\*)$/i;

/** Whether a rule's selector list names the document itself. */
export const isPageSelector = (prelude) =>
  splitTopLevel(prelude).some((selector) => PAGE_SELECTOR.test(selector));

/**
 * Record one declaration of a mapped family under its role. `collect`: role → family → record;
 * `use`: `{ port, page }` (the declaration sits in the port's reset block / on a page-level rule).
 */
export function noteFont(collect, role, family, stack, { port = false, page = false } = {}) {
  if (!collect.has(role)) collect.set(role, new Map());
  const families = collect.get(role);
  const record = families.get(family) ?? { stack, uses: 0, page: false };
  if (!families.has(family)) families.set(family, record);
  if (port) return;
  if (record.uses === 0) record.stack = stack;
  record.uses++;
  record.page ||= page;
}

/** The default stack of a role from its records (see the module comment). */
export function defaultStack(families) {
  const records = [...families.values()];
  let best = records[0];
  for (const record of records) {
    const better =
      record.uses > best.uses || (record.uses === best.uses && record.page && !best.page);
    if (better) best = record;
  }
  return best.stack;
}
