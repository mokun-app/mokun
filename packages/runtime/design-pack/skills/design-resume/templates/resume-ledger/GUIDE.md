---
title: Ledger resume
description: A dense one-column serif resume with ruled headings and nested bullets — applicant-tracking friendly; print-ready Letter.
---

# Ledger resume

**Look.** Black on white, a book serif (Latin Modern Roman, Georgia and Times New Roman as fallbacks), a bold name, a pipe-separated contact line and ruled uppercase section headings; company and dates sit on the two ends of one line, job title and place in italics below.

**Best for.** engineering, data, research and academic résumés, one or two pages, and any application that goes through an applicant tracking system: a single column in plain reading order.

**Structure of the example.** name and contact line → work experience (company and dates, title and place, bullets with optional nested "Key Result:" or "Stack:" sub-bullets) → projects → education → certifications, skills and interests as labelled lines.

## Use it

- Start from `templates/resume-ledger/example.html`: keep its `<style>` block, structure and spacing; replace every word, number and name with the user's facts (labelled placeholders where a fact is missing). Remove an empty section whole.
- Delete the opening `<!-- … -->` comment: it holds the template's design notes, not content. Set the `<title>` to the person's name.
- Use the nested `Key Result:` line only where a role has one number the user can stand behind; drop it elsewhere instead of inventing one.
- Room is the design: to fit a second role, tighten the copy first, then the `.entry` margins; never shrink the body below 10 pt.
- The page is Letter (`@page { size: letter; margin: 0 }`, `.page` 8.5 × 11 in). For A4 set `@page` to `size: A4` and `.page` to `210mm` wide, `min-height: 297mm`.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.

**Rules.** Plain selectable text in reading order; most recent role first; every bullet starts with an action and ends in a result; the page count the user chose holds in print.
