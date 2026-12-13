import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import { jsonSchemaMaxItems } from "../../provider/strict-tools.js";
import {
  CHART_SPEC_SCHEMA,
  OFFICE_INDEX_PATCH_PROPERTIES,
  OFFICE_MUTATE_MODE_SCHEMA
} from "./artifact-spec-schemas.js";
import { OFFICE_LIMITS } from "../office-spec-limits.js";

import { toolIcons } from "./tool-icons.js";
export const PRESENTATION_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "create_presentation",
      description: `Create or incrementally update a polished .pptx PowerPoint presentation from a structured spec.
Do not use pptxgenjs, LibreOffice, python-pptx, or pip/npm — this renderer is the Office path.
Call this with the deck description — slides, content, theme, and layout. Large decks: mode "append" (end) or "patch" with inventory[].index.
One layout per slide: extra table/chart/quote/columns/image keys on another layout are ignored, not rendered. Layouts "table" and "chart" are their own slides.
Layout "table" renders clean data tables (strong header rule, hairline rows, figures right-aligned) — to replicate a table design from an attached image, read its structure and hex colors into the slide's table spec.
The file is saved to the workspace and the path is returned.

LAYOUTS available per slide:
  "title"         — Cover slide: large title + subtitle + byline (body); company/author become the kicker
  "title-content" — Heading + body text or bullets (most common)
  "bullets"       — Heading + subtitle + bullet list (great for key points)
  "two-column"    — Heading + two side-by-side columns (compare/contrast)
  "image-right"   — Text left, image right (visual storytelling)
  "image-left"    — Image left, text right
  "quote"         — Large pull-quote with attribution (closer or rhythm break)
  "section"       — Section divider: big number + label (chapter breaks)
  "blank"         — Empty slide for manual content

LOOK & FEEL — pick a "themePreset", do NOT hand-pick colors:
  Three curated designs; the renderer owns palette, type, backdrop and surfaces:
    "studio"    — light Swiss studio: warm off-white, ink type, cobalt accent, white cards (default, safe for anything)
    "midnight"  — dark cinematic keynote: aurora glow backdrop, violet/aqua accents, glass panels (launches, product, tech)
    "editorial" — warm magazine: cream paper, serif headlines, vermilion accent, hairline rules (reports, strategy, storytelling)
  Only use the "theme" object to tweak ONE color on top of a preset (rare). Colors
  there are hex WITHOUT '#' (e.g. "2563EB").

DESIGN RULES:
  - Short parallel bullets (2–6 points, optional level-1 detail each) render as a numbered card grid automatically.
  - Optional slide transition/animation and theme headingFont/bodyFont are written into the .pptx.

TIPS for gorgeous slides:
  - Start with a "title" slide, end with a "quote" or "title" slide as a closer.
  - Use "section" slides or sections[] to divide major topics.
  - Keep bullets to 4–6 items max; use level 0 for main points, level 1 for sub-points.
  - Add speaker notes to every slide for presenter context.
  - Use accentOverride on section slides to create visual variety.`,

      parameters: {
        type: "object",
        properties: {
          mode: OFFICE_MUTATE_MODE_SCHEMA,
          template: {
            type: "string",
            description:
              "Optional template file (a .potx or any .pptx the chat can read): the slides are built on its masters and layouts (backgrounds, logos, slide size); content comes from this call."
          },
          title: {
            type: "string",
            description: "Deck title. Also used as the default filename."
          },
          path: {
            type: "string",
            description:
              "Optional path, e.g. brief.pptx. With a working folder attached, relative paths land in it (default <title>.pptx, never overwriting a file Mokun did not create); otherwise under artifacts/ (default presentations/<title>.pptx). An explicit artifacts/ path stays an artifact. Required for append/patch."
          },
          author: { type: "string" },
          company: { type: "string" },
          themePreset: {
            type: "string",
            enum: ["studio", "midnight", "editorial"],
            description:
              "Curated design — the renderer owns palette, fonts, backdrop and surfaces. studio (light, default), midnight (dark keynote), editorial (warm serif). Strongly preferred over a hand-built theme."
          },
          slideNumber: {
            type: "boolean",
            description: "Slide number on every slide."
          },
          theme: {
            type: "object",
            description:
              "Optional overrides layered on top of themePreset. All colors are hex WITHOUT '#'. Usually unnecessary — prefer themePreset.",
            properties: {
              background: { type: "string" },
              accent: { type: "string", description: "Kickers, markers, first chart series." },
              accentSecondary: { type: "string" },
              textColor: { type: "string" },
              mutedColor: { type: "string" },
              headingFont: { type: "string" },
              bodyFont: { type: "string" }
            }
          },
          slides: {
            type: "array",
            ...jsonSchemaMaxItems(OFFICE_LIMITS.pptxSlides),
            description: "Ordered list of slides.",
            items: {
              type: "object",
              properties: {
                layout: {
                  type: "string",
                  enum: [
                    "title",
                    "title-content",
                    "two-column",
                    "image-right",
                    "image-left",
                    "quote",
                    "section",
                    "bullets",
                    "table",
                    "chart",
                    "blank"
                  ]
                },
                title: { type: "string" },
                subtitle: { type: "string" },
                body: { type: "string" },
                bullets: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      text: { type: "string" },
                      level: { type: "number", description: "Indent 0–3." },
                      bold: { type: "boolean" },
                      icon: { type: "string", description: "Emoji prefix." }
                    },
                    required: ["text"]
                  }
                },
                table: {
                  type: "object",
                  description:
                    'Data table (table layout): {columns: ["…"], rows: [["…"]], zebra?, headerFill?, headerColor?, zebraFill?, borderColor?: hex like "1A3C6E"}. Use hex colors from a source image to replicate its design.',
                  properties: {
                    columns: { type: "array", items: { type: "string" } },
                    rows: { type: "array" },
                    zebra: { type: "boolean" },
                    headerFill: { type: "string" },
                    headerColor: { type: "string" },
                    zebraFill: { type: "string" },
                    borderColor: { type: "string" }
                  },
                  required: ["columns", "rows"]
                },
                chart: {
                  ...CHART_SPEC_SCHEMA,
                  description: `Native chart (chart layout). ${CHART_SPEC_SCHEMA.description}`
                },
                columnLeft: {
                  type: "object",
                  description: "Two-column layout.",
                  properties: {
                    heading: { type: "string" },
                    body: { type: "string" },
                    bullets: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          text: { type: "string" },
                          level: { type: "number" },
                          bold: { type: "boolean" },
                          icon: { type: "string" }
                        },
                        required: ["text"]
                      }
                    }
                  }
                },
                columnRight: {
                  type: "object",
                  description: "Two-column layout.",
                  properties: {
                    heading: { type: "string" },
                    body: { type: "string" },
                    bullets: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          text: { type: "string" },
                          level: { type: "number" },
                          bold: { type: "boolean" },
                          icon: { type: "string" }
                        },
                        required: ["text"]
                      }
                    }
                  }
                },
                quote: { type: "string", description: "Quote layout." },
                quoteAttribution: { type: "string" },
                sectionNumber: { type: "string", description: "Section layout, e.g. '01'." },
                imageUrl: {
                  type: "string",
                  description: "URL or workspace path (image layouts)."
                },
                imageCaption: { type: "string" },
                accentOverride: { type: "string", description: "Hex, no #; this slide only." },
                footnote: { type: "string", description: "Source line at the bottom." },
                notes: { type: "string", description: "Speaker notes." },
                bodyRuns: {
                  type: "array",
                  description: "Formatted runs; used when body is omitted.",
                  items: {
                    type: "object",
                    properties: {
                      text: { type: "string" },
                      bold: { type: "boolean" },
                      italic: { type: "boolean" },
                      underline: { type: "boolean" },
                      color: { type: "string" },
                      fontSize: { type: "number" },
                      link: { type: "string" }
                    }
                  }
                },
                textBoxes: {
                  type: "array",
                  ...jsonSchemaMaxItems(OFFICE_LIMITS.pptxTextBoxes),
                  description: "Placed text boxes, inches (16:9).",
                  items: {
                    type: "object",
                    properties: {
                      x: { type: "number" },
                      y: { type: "number" },
                      width: { type: "number" },
                      height: { type: "number" },
                      w: { type: "number" },
                      h: { type: "number" },
                      text: { type: "string" },
                      fontSize: { type: "number" },
                      bold: { type: "boolean" },
                      color: { type: "string" },
                      link: { type: "string" }
                    }
                  }
                },
                links: {
                  type: "array",
                  description: "Hyperlinks: {text, url} or {text, targetSlide}.",
                  items: {
                    type: "object",
                    properties: {
                      text: { type: "string" },
                      url: { type: "string" },
                      href: { type: "string" },
                      targetSlide: { type: "number" }
                    }
                  }
                },
                background: { type: "string", description: "Hex, no #." },
                transition: {
                  type: "string",
                  enum: ["fade", "push", "wipe", "split", "reveal", "cover", "none"]
                },
                animation: { type: "string", enum: ["appear", "fade", "none"] },
                section: { type: "string", description: "Section this slide starts." }
              },
              required: ["layout"]
            }
          },
          sections: {
            type: "array",
            description: "Named PowerPoint sections: [{title, startSlide}]. startSlide is 0-based.",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                startSlide: { type: "number" }
              }
            }
          },
          patch: {
            type: "array",
            description: 'mode "patch": [{index, delete?, insert?: "before"|"after", slide?}].',
            items: {
              type: "object",
              properties: {
                ...OFFICE_INDEX_PATCH_PROPERTIES,
                slide: { type: "object", additionalProperties: true }
              },
              required: ["index"]
            }
          }
        },
        required: []
      }
    }
  }
];

export const PRESENTATION_TOOLS_ICONS = toolIcons({
  document: ["create_presentation"]
});
