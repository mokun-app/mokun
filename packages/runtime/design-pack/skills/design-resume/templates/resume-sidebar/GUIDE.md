---
title: Sidebar resume
description: A two-column resume with a dark colored rail for contact and skills and a wide main column; print-ready Letter.
---

# Sidebar resume

**Look.** A Letter sheet split into a 2.7 in navy rail (`--accent: #2b3a55`, white and pale-blue text) and a white main column with navy uppercase section headings, a short underline rule and round bullets. Helvetica Neue and Arial.

**Best for.** targeted applications that people read directly — engineering, data, product and operations roles with a long skills list. Two-column layouts parse worse in applicant tracking systems: for mass applications prefer the one-column ledger resume.

**Structure of the example.** rail: name, headline, contact, skills in labelled groups, certifications, awards, education → main column: profile → experience (title and company on one line, dates and place below, bullets) → projects.

## Use it

- Start from `templates/resume-sidebar/example.html`: keep its `<style>` block, structure and spacing; replace every word, number and name with the user's facts (labelled placeholders where a fact is missing). Remove an empty rail group or main section whole.
- Delete the opening `<!-- TEMPLATE … -->` comment: it holds the template's design notes, not content. Set the `<title>` to the person's name.
- Keep the example's tokens. With a project design system, link its stylesheet as `references/page-tokens.md` says: the system's roles replace the example's defaults — never retype or rebind them.
- The rail is a solid fill, so it only prints with background graphics: check the exported PDF, and add `print-color-adjust: exact` on `.side` when the rail comes out white.
- The page is Letter (`@page { size: letter; margin: 0 }`, `.page` 8.5 × 11 in). For A4 set `@page` to `size: A4` and `.page` to `210mm` wide, `min-height: 297mm`.

**Rules.** Keep skills as grouped text, not bars or stars; one page must hold in print; the rail carries reference facts, the main column carries the story and the results.
