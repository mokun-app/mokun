import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

import { toolIcons } from "./tool-icons.js";
export const INLINE_WIDGET_TOOLS: ProviderToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "create_inline_widget",
      description:
        "Render a native widget in the chat from compact structured data (tables, comparison cards, checklists, metric strips, timelines, image galleries, charts) that read better as UI than prose. Not for large apps or long dashboards: use an artifact. `replies` adds follow-up buttons and an item's `reply` makes it clickable; a click sends that text as the user's next message, so put the next steps there and end your turn. For a decision you cannot continue without, use request_user_input.",
      parameters: {
        type: "object" as const,
        properties: {
          kind: {
            type: "string",
            enum: [
              "table",
              "cards",
              "checklist",
              "metric-strip",
              "timeline",
              "image-gallery",
              "chart"
            ],
            description:
              "Widget type. table for compact rows, cards for comparable options, checklist for actionable items, metric-strip for a few KPIs, timeline for ordered events, image-gallery to show web images inline in the chat (items need imageUrl), chart for numbers (needs chart)."
          },
          title: {
            type: "string",
            description: "Short widget title shown above the inline UI."
          },
          subtitle: {
            type: "string",
            description: "Optional one-line context; keep it concise."
          },
          columns: {
            type: "array",
            items: {
              type: "object",
              properties: {
                key: { type: "string" },
                label: { type: "string" },
                numeric: { type: "boolean" }
              },
              required: ["key", "label"]
            },
            description:
              "For table widgets: [{key,label,numeric?}]. Keep to 2-6 columns for chat readability."
          },
          rows: {
            type: "array",
            items: { type: "object", additionalProperties: true },
            description:
              "For table widgets: array of row objects keyed by column key. Keep to at most 12 rows."
          },
          metrics: {
            type: "array",
            items: {
              type: "object",
              properties: {
                label: { type: "string" },
                value: { type: "string" },
                detail: { type: "string" },
                tone: { type: "string", enum: ["neutral", "success", "warning", "danger"] }
              },
              required: ["label", "value"]
            },
            description:
              "For metric-strip widgets: [{label,value,detail?,tone?}]. tone may be neutral, success, warning, or danger."
          },
          items: {
            type: "array",
            items: { type: "object", additionalProperties: true },
            description:
              "For cards/checklist/timeline widgets: [{title,subtitle?,detail?,status?,tone?,reply?}]. reply: the message sent as the user's when they click the item. For image-gallery (and optionally cards): add imageUrl (direct https image link, e.g. ending in .jpg/.png/.webp or an image CDN URL) and optional linkUrl (https page to open on click). Keep copy specific and useful."
          },
          chart: {
            type: "object",
            additionalProperties: true,
            description:
              "For chart widgets: {type: bar|line|pie|stacked|scatter, categories, series:[{name,values}], unit?}. Inline numbers only."
          },
          replies: {
            type: "array",
            items: { type: "string" },
            description:
              "Up to 4 short follow-up messages shown as buttons under the widget; the button text is sent as the user's next message."
          }
        },
        required: ["kind", "title"]
      }
    }
  }
];

export const INLINE_WIDGET_TOOLS_ICONS = toolIcons({
  write: ["create_inline_widget"]
});
