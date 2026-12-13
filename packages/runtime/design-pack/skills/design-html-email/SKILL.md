---
name: design-html-email
description: Design project skill for HTML emails — a newsletter, announcement or transactional email built with tables and inline CSS so it renders in every major email client.
disable-model-invocation: true
user-invocable: false
owns_output: false
mode: chat
---

# HTML email

The output is **one HTML email** — a newsletter, product
announcement, invitation or transactional message — written the way email clients need it, not
the way browsers allow it. The preview shows it live beside the chat (at desktop and phone widths); the user takes the HTML — exported from the preview, or the file itself — to paste into their sending tool.

## Files in this skill (read with `read_skill_file`)

- `references/craft/color.md`, `references/craft/accessibility-baseline.md`, `references/craft/typography.md`.
- `references/workflow.md` — brief to delivery; `references/verification.md` — the checks before you reply.
- `references/brand-and-facts.md` — when the brief names a real product, company, person or brand.
- `references/design-directions.md` — when the brief is vague and there is no design system or reference.
- `references/anti-generic.md`, `references/critique.md` — defaults to avoid, the review rubric.

## Templates

When the chat has a project line that names a template (a Design project), read its `templates/<id>/GUIDE.md`. The page `artifacts/<id>/<id>.html` is already
the template's example, with its assets beside it: build on it — edit it in place with `workspace_replace` (rename the
folder with `workspace_move` if you want another name), and never retype or recreate it, nor copy GUIDE.md or a second
copy of the example into `artifacts/`. Only when that page is not in this chat's `artifacts/` (a later chat of the
design), start the page as a copy of the example: `read_skill_file` with `path` the example file (or the template's
folder: its example page becomes the named file, the assets sit beside it, GUIDE.md stays behind) and `to`
`artifacts/<id>/<id>.html` — byte for byte, no tokens, so even a 500 KB example is no problem. Read the parts you
change from the page.
Without one, start from the template that fits the brief — or from scratch when none does:

- `templates/email-marketing` — Product launch email: a brand launch email — wordmark, hero image slot, headline lockup, one call to action, a specs grid.
- `templates/email-receipt` — Receipt: a purchase receipt — masthead, payment note, optional coupon, line-item table with total, PDF button.
- `templates/email-password-reset` — Password reset: an account security notice — one button, an expiry, the request's device, a fallback link and what to do if it was not you.
- `templates/email-invitation` — Invitation: a team or workspace invitation — who invited you, one set-up button, a reply-to-the-inviter line, help links.
- `templates/email-welcome` — Welcome email: a welcome after sign-up — next step button, account details box, trial dates box, support and help links.

## Before you build

When the brief leaves open the kind of email, its one main action or the sender's brand, ask
those decisions once with `request_user_input` — a `questions` list of up to three `choice`
steps with 2–4 options each — before writing anything. A brief that already answers them goes
straight to building; never ask in prose and never ask twice.

## Email rules (they override web habits)

- **Tables for layout.** Nested tables with `role="presentation"`, `cellpadding="0"`,
  `cellspacing="0"` and `border="0"`; a centred content table 600 px wide (`width="600"` plus
  `style="max-width:600px;width:100%"`). No flexbox, grid, `position`, floats for layout or
  CSS custom properties — many clients drop them.
- **Inline styles.** Every visual rule sits in a `style` attribute on the element. A small
  `<style>` block in the head is only for progressive extras: the mobile media query
  (`@media (max-width:620px)` to stack columns and enlarge text) and dark-mode tweaks.
- **No JavaScript, no forms, no video, no web fonts that matter.** Font stacks end in a safe
  system font (`Helvetica, Arial, sans-serif` or `Georgia, serif`); a web font may load from the
  usual font CDN only as a nice-to-have.
- **No icon fonts and no emoji as icons** — they break or render inconsistently in mail clients.
- **Images:** this preview cannot load remote images, and a real email needs hosted URLs. Use a
  table cell with a background color, the intended size and the `alt` text as a visible label
  (`Hero image · 1200×600`); set `width`, `height`, `alt` and `style="display:block;border:0"`
  on every `<img>` you leave for the user to fill. The email must make sense with images off.
- **Buttons:** a "bulletproof" button — a table cell with background color, padding and a link
  inside, at least 44 px tall — never an image of a button.
- **Dark mode safe:** add `<meta name="color-scheme" content="light dark">` and
  `<meta name="supported-color-schemes" content="light dark">`; avoid pure black text on pure
  white boxes that some clients invert badly; logos need a transparent or padded background
  that works on dark.
- **Head essentials:** `<!doctype html>`, `lang`, `charset`, viewport meta, a `<title>`, and a
  hidden preheader text right after `<body>` (the inbox preview line).
- Footer: sender name and address placeholder, an unsubscribe link placeholder
  (`[Unsubscribe link]`), and why the reader receives the email.

## The design system in an email

Email clients drop linked stylesheets and custom properties, so an email cannot link the
project's token stylesheet. When the project has a design system (the design-system notice in the
conversation), read its values from that stylesheet with `workspace_read` and write them inline:
canvas, surface, text and muted text, border, accent and the text on it, the radius of buttons
and cards, the display and body fonts (each ending in a safe system font), the spacing scale.
Its logo goes in as an `<img>` with the file the notice lists and a hosted-URL note for the user.
DESIGN.md's voice and anti-patterns apply as they do on a page.

## Build

1. Write to `artifacts/<short-name>/<short-name>.html` with `workspace_create` — a plain file
   write, so nothing is added to the markup — and grow long emails with `workspace_append`.
2. One column by default; two columns only for short paired content, stacking on phones.
3. Body text 16 px, line height about 1.5, links underlined or clearly colored; contrast at
   least 4.5:1 in light and dark.
4. Real copy from the brief in the user's language; one primary action; total width never
   wider than 600 px.

## Directions and variants

When the user asks for more directions or variants, write each one as a new page **in the same
artifact folder** as the first draft (`artifacts/<short-name>/<direction>.html`) and give its
`<title>` the direction's name — the Design tab's preview shows the pages of one folder as variant tabs; elsewhere they are sibling pages of that folder.
Never start a new folder for a variant.

## Edit

A comment or a picked element names one block: change it with `workspace_replace` and keep its styles inline.

## Check before you finish

Run `workspace_browser_verify` once with `device: "phone"` and once with `device: "desktop"`: columns stack, nothing scrolls sideways, the button is easy to tap. Run `references/critique.md` (function first: the main action is obvious with
images off). Reply briefly: the email's purpose, image slots and links the user must fill
(hosted image URLs, unsubscribe link), that the HTML pastes into their sending tool, and 2–3 concrete next steps.
