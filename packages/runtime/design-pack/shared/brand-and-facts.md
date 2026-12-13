# Facts and brand assets

## Facts before assumptions

When a brief names a real product, company, person, event, version or a recent release, look it
up before you design — with `web_search`, then `web_fetch` on one to three authoritative pages
(the official site, its press page, documentation). Confirm that it exists, its current name and
version, and the specifics the design will state. Never rely on memory for anything that may
have changed; if your inner voice says "I think it has not been released yet" or "it is probably
version N", that is the moment to search. When the sources stay vague, ask the user instead of
guessing. Ten seconds of searching is cheaper than a design built on a wrong premise.

Write what you confirmed — with the source URLs — into the brand notes below, and design only
from those notes.

## Brand assets: recognition comes from assets, not from colors

A brand is recognised first by its **logo**, then by its **product** (photos or renders for a
physical product, real interface screenshots for a digital one), and only then by its colors,
type and tone. A page with the right colors but no logo and no real product looks generic.

1. **Ask once for everything** with `request_user_input` (or in your first reply when you have
   other questions too): logo (SVG or a large PNG), product images or interface screenshots,
   brand colors, fonts, brand guidelines or the official website. The user can attach files.
2. **Look up the rest** from official sources only: the brand's press or media kit page, its
   website header and product pages, its app store listing, its published guidelines.
   `web_search` with `type: "images"` helps find where official imagery lives.
3. **Use real assets, never imitations.**
   - Logo: use the user's file, or the official SVG markup copied verbatim into the artifact
     folder (`artifacts/<name>/brand/logo.svg`) when an official source serves it as SVG. Never
     redraw, trace, approximate or "recreate" a logo, and never set a brand name in a font to
     stand in for its wordmark.
   - Product and interface images: the user's attachments, referenced from the page with a
     relative path. Remote images do not load in the preview, so a hosted URL is no substitute.
   - Missing asset: a labelled placeholder block with the intended size (`Product render ·
1600×1200 — to be provided`) and a line in your reply asking for it. An image you generate
     with a connected image tool may illustrate a mood or a scene, never the brand's actual
     product or logo.
4. **Colors and fonts** come from the brand's own pages or guidelines; prefer values used often
   over one-offs. A screenshot can carry the colors of a customer's content rather than the
   brand's — tell them apart. Marketing site and product interface may use different palettes;
   pick the one that fits the deliverable and say which.
5. **Write `artifacts/<name>/brand-notes.md`** before the first draft: sources with dates,
   logo files and how they may be used, product images, colors (role, value, source), fonts
   (with stand-ins for faces that are not available), three to five tone words, and what the
   brand clearly avoids. Then put the colors and fonts into the page's tokens and use only
   those; a color that is not in the notes does not go on the page.

When no logo can be found at all, stop and ask — a brand design without the brand's mark is the
one failure this protocol exists to prevent.
