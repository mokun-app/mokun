import { buildSampleTemplate, SAMPLE_PNG } from "./build-template.js";

const TITLE_BOX = { x: 600_000, y: 400_000, cx: 10_000_000, cy: 900_000 };

/** Names of the layouts of `northwindTemplate`, as a catalog lists them (the file spells `&` as `&amp;`). */
export const NORTHWIND_LAYOUTS = ["Title Slide", "Agenda & Notes", "Blank"] as const;

/**
 * "Northwind Sample": a template with a logo on its master and three named
 * layouts, the last one blank; 16:9 unless `size` says otherwise.
 */
export function northwindTemplate(size?: { cx: number; cy: number }): Uint8Array {
  return buildSampleTemplate({
    ...(size ? { size } : {}),
    masters: [
      {
        placeholders: [{ type: "title", name: "Master Title", box: TITLE_BOX }],
        logo: { name: "Northwind logo", media: "logo.png", bytes: SAMPLE_PNG },
        layouts: [
          {
            name: "Title Slide",
            placeholders: [{ type: "ctrTitle", name: "Title 1", box: TITLE_BOX }]
          },
          {
            name: "Agenda &amp; Notes",
            placeholders: [
              { type: "title", name: "Title 1" },
              { idx: 1, name: "Content 2" }
            ]
          },
          { name: "Blank", placeholders: [] }
        ]
      }
    ]
  });
}
