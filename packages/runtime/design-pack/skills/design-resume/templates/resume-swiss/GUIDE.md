---
title: Swiss resume
description: A typographic one-page resume — huge uppercase name, a ruled label gutter and one red accent; print-ready Letter.
---

# Swiss resume

**Look.** A white Letter sheet on a light grey page, near-black ink and a single red (`#e3000f`) used for the full stop after the name, the small tick above each section label and the slashes in the contact line. Helvetica Neue (Helvetica, Arial as fallbacks), a 42 pt uppercase name, hairline rules, no rounded corners or shadows.

**Best for.** designers, marketers, writers, architects and anyone whose résumé should carry typographic confidence; one page of strong hierarchy rather than a dense list.

**Structure of the example.** masthead (name, uppercase headline, contact line) → rows of a narrow label gutter and a wide content column: profile → experience (role and dates on one line, company and place below, dash bullets) → education → skills as outlined tags → certifications → languages.

## Use it

- Start from `templates/resume-swiss/example.html`: keep its `<style>` block, structure and spacing; replace every word, number and name with the user's facts (labelled placeholders where a fact is missing). Delete a section's whole `<section class="row">` when it has nothing to show.
- Delete the opening `<!-- TEMPLATE … -->` comment: it holds the template's design notes, not content. Set the `<title>` to the person's name.
- The page is Letter (`@page { size: letter; margin: 0 }`, `.page` 8.5 × 11 in). For A4 set `@page` to `size: A4` and `.page` to `210mm` wide, `min-height: 297mm`.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- Skills read as plain tags, not bars; keep them to what the target role asks for.

**Rules.** One page must hold in print; every role has two to four result-led bullets; contact details are the user's or placeholders; the name stays the largest thing on the page.
