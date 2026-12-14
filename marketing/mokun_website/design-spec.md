# Mokun Website — Design notes

**What the page has to land:** Mokun is an agent workspace — chat, code and design, with files,
Office documents, a browser, automations, an iPhone app and a Chrome extension — that fits the
model on your own machine and works with every other one. The visitors it is written for run
their own models (LM Studio, Ollama, llama.cpp): developers, tinkerers, and people whose files may
not leave the machine. They should find the mechanisms that make a local model hold up, an honest
word on hardware, and their own kind of job.

## The story

1. **Promise (hero).** "An AI agent that _fits_ on your own machine." / "Ein KI-Agent, der auf
   deinen Rechner _passt_." — "fits" is the word this audience asks of every model. One sentence on
   what it is and the cache mechanism, then the terms (cloud models too, no account, Apache 2.0).
   Beside it on wide screens, below it on phones: the promo tour as a silent loop.
2. **Built for the model on your computer** (the ink band, right after the hero). Six mechanisms
   from the code: server and real context found, byte-stable request start, size-aware guidance,
   strict tool schemas, sampling from model cards, the bundled small models. Then **what to expect
   from your hardware** (honest sizes, and that a small model still makes mistakes), **any other
   model** (names, no logos) and **what stays on your machine**.
3. **What people hand it.** Six asks from people who run their own models, each with who asks,
   what comes back and one concrete detail.
4. **How it works.** Chat, Code, Design and Automations, one row each. Design shows real template
   pages, not its empty start screen. The helpers' coffee cups close the section.
5. **Ways in.** Desktop (macOS / Windows / Linux switch, hidden on phones), the extension and the
   iPhone.
6. **Open source** with a short developer note.
7. **Download**, which tells the truth before the first release (the buttons say "follow"), and
   tells phone visitors that Mokun runs on a computer, with a link to send to themselves. Then
   **questions**.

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
  ink, contrast at least 4.5:1 for text, the platform switch as ARIA tabs. The only things that
  move on their own are the silent tour loop and the provider belt; both stop under reduced
  motion (the tour under Save-Data too), and the page works without JavaScript.
