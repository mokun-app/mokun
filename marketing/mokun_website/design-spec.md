# Mokun Website — Design notes

**What the page has to land:** Mokun is an AI agent — chat, code and design, with files,
Office documents, a browser, automations, an iPhone app and a Chrome extension — that fits the
model on your own machine and works with every other one. The visitors it is written for run
their own models (LM Studio, Ollama, llama.cpp): developers, tinkerers, and people whose files may
not leave the machine. They should find the mechanisms that make a local model hold up, an honest
word on hardware, and their own kind of job.

## The story

One idea per screen, few words each, the product shown large (after phosapp.co's rhythm, and the
order Evil Martians found on 100 devtool pages:
https://evilmartians.com/chronicles/we-studied-100-devtool-landing-pages-here-is-what-actually-works-in-2025).

1. **Promise (hero).** Kicker "Open source · Apache 2.0", then "An AI agent that _fits_ / on
   your own machine." — "fits" is the word this audience asks of every model. One line on what it
   is, the download button and a lighter GitHub button, the terms, then the promo tour below as a
   silent loop (vertical cut on narrow or portrait screens).
2. **Works with.** A slow belt of provider marks, local servers first.
3. **One app, three ways to work.** A Chat / Code / Design pill switch with one big picture each
   and one line of words.
4. **Or stay in your terminal.** One line and one big picture of the terminal client, on the
   same ground as the switch above it.
5. **Tuned and tested on local models.** Three tiles: the server and its real context found,
   tool calls that hold, guidance sized to the model.
6. **Also built in.** One big automation card with its screen, then one sheet of smaller
   features (projects, memory, whiteboard, skills, connectors, Office files, browser, voice,
   checkpoints).
7. **Privacy** as one sentence on the ink band.
8. **Ways in.** Desktop, the extension and the iPhone (drawn phone), the phone "Coming soon";
   the download card links the extension in the Chrome Web Store and says "Coming soon" for the phone.
9. **Open source**, the **download cards** (ready for the first release), the **questions**.

## Brand rules

- **One figure everywhere:** the bulging cup with the `>_` face (`assets/img/hand/cup.svg`,
  `app-icon.svg`); the sub-agents' cups only where helpers are meant.
- **Wordmark:** lowercase "mokun" (`hand/wordmark.svg`, Fraunces Soft as outlines, printed through a
  mask in the current ink). In running text: "Mokun".
- **Print:** flat apricot `#eba06a`, paper `#fcf8f2`, ink `#1f1410`. 2 px ink lines, hard offset
  prints (an ink or apricot copy 10 px off register behind a frame), paper grain from the same
  filter as the installer and the disk image. No blur, no gradients, no glow.
- **Dark:** the same print on an ink ground; inks swap roles (cream lines, apricot offsets), the
  screenshots switch to the app's dark theme. Apricot blocks (download, cups, cards) stay apricot.
- **Type:** headings Pagella (TeX Gyre Pagella, local files), body Geist. Italic Pagella with the
  hand-drawn stroke marks the one emphasized word of a heading.
- **Copy:** plain and concrete; asks written the way a person types them. No feature lists with
  icons, no slogans built from two matching halves, no hype questions. Say each fact once on the
  page (`docs/GUI-Design-Rules.md`, C7).
- **Phones:** text on a screenshot stays readable — phones get the app's own narrow window, or
  nothing, never a desktop window shrunk to fit.
- **Honesty:** every screenshot is the real app with invented data, and the page says so once.
  Every number comes from the code (README, "Numbers and claims"). Design examples are the app's
  real templates, credited to the project they come from.
- **Accessibility:** one `h1`, sections with `h2`, ink focus rings on light grounds and apricot on
  ink, contrast at least 4.5:1 for text, the mode switch as ARIA tabs. The only things that
  move on their own are the silent tour loop and the provider belt; both stop under reduced
  motion (the tour under Save-Data too), and the page works without JavaScript.
