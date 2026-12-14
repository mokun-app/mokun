# Mokun Website — Design notes

**What the page has to land:** Mokun is one AI workspace — chat, code and design, with files,
Office documents, a browser, memory, an iPhone app and a Chrome extension — in one app on your
own computer. It is built for local models and works with every other one. A visitor, most of
them not developers, should see their own kind of job in it and know where their files stay.

## The story

1. **Promise (hero).** "One AI workspace. Built for _local_ models. Works with any model." /
   "Ein KI-Arbeitsplatz. Gebaut für _lokale_ Modelle. Läuft mit jedem Modell." Then what is in the one app,
   and that it gets the most out of a model on your machine and works with the cloud models you
   already use. Terms: no account, free and open source. The real app underneath (running a local
   Qwen model), and the one sentence that says every screen is the real app with invented data.
2. **What people hand it.** Six asks as a person types them, what comes back, and one concrete
   detail each (the fee it found, the receipts that never left the computer). Breadth by example.
3. **How it works.** Chat, Code, Design and Automations, one row each with a large, readable
   screen. Code carries the supporting point that a fix is checked before it is called done, and
   that every change can be rewound. The helpers' coffee cups close the section.
4. **Built for the model on your computer** (the ink band). Four facts from the code: local
   servers found by themselves, a byte-stable request start so the local cache is reused, guidance
   that adapts to small local, capable local and hosted models, and the small on-device models the
   app brings (document search, OCR, speech). Then **and with any other model**: ChatGPT plan, 27
   provider types, any OpenAI-compatible server, MCP.
5. **Your computer does the work.** Four short, checkable facts about files, sandbox, keys and
   what leaves the machine.
6. **Ways in.** Desktop (macOS / Windows / Linux switch), the extension and the iPhone.
7. **Also in the box**, then **open source** with a short developer note.
8. **Download**, which tells the truth before the first release, then **questions**.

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
- **Honesty:** every screenshot is the real app with invented data, and the page says so once.
  Every number comes from the code (README, "Numbers and claims"). Design examples are the app's
  real templates, credited to the project they come from.
- **Accessibility:** one `h1`, sections with `h2`, ink focus rings on light grounds and apricot on
  ink, contrast at least 4.5:1 for text, the platform switch as ARIA tabs, nothing moves on its
  own, every animation stops under reduced motion, and the page works without JavaScript.
