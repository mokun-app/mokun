/**
 * The page layouts the generating sketch draws, authored on a 16:10 sheet in
 * unit coordinates. A kind of page has its layout and that layout's mirror
 * image; a page whose kind is not known gets a neutral one. Counts differ on purpose, so every morph has
 * shapes that grow in and shapes that fold away. Mirrors Mac
 * `DesignGeneratingCompositions.swift`.
 */

import type { Point, Rect, SketchKind } from "./design-generating-outline.js";

export type SketchTone = "outline" | "soft" | "panel" | "accent";

/** How much of its colour a shape's fill carries once filled. */
export const TONE_FILL: Record<SketchTone, number> = {
  outline: 0,
  soft: 0.55,
  panel: 0.9,
  accent: 0.24
};

export interface Primitive {
  kind: SketchKind;
  rect: Rect;
  tone: SketchTone;
}

export interface Guide {
  axis: "vertical" | "horizontal";
  position: number;
}

/** A measured span; the label is a bare number, never a word. */
export interface Dimension {
  label: string;
  from: Point;
  to: Point;
}

export interface Composition {
  guides: Guide[];
  primitives: Primitive[];
  dimensions: Dimension[];
}

const shape = (
  kind: SketchKind,
  x: number,
  y: number,
  width: number,
  height: number,
  tone: SketchTone
): Primitive => ({ kind, rect: { x, y, width, height }, tone });

const dim = (label: string, x1: number, y1: number, x2: number, y2: number): Dimension => ({
  label,
  from: { x: x1, y: y1 },
  to: { x: x2, y: y2 }
});

const guides = (vertical: number[], horizontal: number[]): Guide[] => [
  ...vertical.map((position): Guide => ({ axis: "vertical", position })),
  ...horizontal.map((position): Guide => ({ axis: "horizontal", position }))
];

const landing: Composition = {
  guides: guides([0.06, 0.54, 0.94], [0.24, 0.56, 0.76]),
  primitives: [
    shape("bar", 0.06, 0.07, 0.07, 0.025, "soft"),
    shape("bar", 0.52, 0.07, 0.07, 0.02, "soft"),
    shape("bar", 0.61, 0.07, 0.07, 0.02, "soft"),
    shape("bar", 0.7, 0.07, 0.07, 0.02, "soft"),
    shape("button", 0.84, 0.055, 0.1, 0.055, "accent"),
    shape("bar", 0.06, 0.24, 0.4, 0.045, "soft"),
    shape("bar", 0.06, 0.31, 0.32, 0.045, "soft"),
    shape("bar", 0.06, 0.43, 0.36, 0.02, "soft"),
    shape("bar", 0.06, 0.47, 0.3, 0.02, "soft"),
    shape("button", 0.06, 0.56, 0.14, 0.065, "accent"),
    shape("button", 0.22, 0.56, 0.12, 0.065, "outline"),
    shape("image", 0.54, 0.2, 0.4, 0.46, "soft"),
    shape("block", 0.06, 0.76, 0.28, 0.17, "panel"),
    shape("block", 0.36, 0.76, 0.28, 0.17, "panel"),
    shape("block", 0.66, 0.76, 0.28, 0.17, "panel")
  ],
  dimensions: [
    dim("1280", 0.54, 0.71, 0.94, 0.71),
    dim("24", 0.34, 0.85, 0.36, 0.85),
    dim("48", 0.97, 0.2, 0.97, 0.66)
  ]
};

const slides: Composition = {
  guides: guides([0.05, 0.67, 0.74], [0.12, 0.68]),
  primitives: [
    shape("block", 0.05, 0.12, 0.62, 0.56, "panel"),
    shape("bar", 0.09, 0.22, 0.08, 0.02, "accent"),
    shape("bar", 0.09, 0.3, 0.38, 0.06, "soft"),
    shape("bar", 0.09, 0.4, 0.26, 0.03, "soft"),
    shape("circle", 0.56, 0.18, 0.075, 0.12, "soft"),
    shape("block", 0.74, 0.12, 0.21, 0.17, "soft"),
    shape("block", 0.74, 0.33, 0.21, 0.17, "soft"),
    shape("block", 0.74, 0.54, 0.21, 0.17, "soft"),
    shape("bar", 0.05, 0.76, 0.5, 0.025, "soft"),
    shape("bar", 0.05, 0.81, 0.4, 0.025, "soft"),
    shape("bar", 0.05, 0.86, 0.3, 0.025, "soft")
  ],
  dimensions: [
    dim("1920", 0.05, 0.715, 0.67, 0.715),
    dim("1080", 0.03, 0.12, 0.03, 0.68),
    dim("12", 0.67, 0.4, 0.74, 0.4)
  ]
};

const dashboard: Composition = {
  guides: guides([0.04, 0.22, 0.94], [0.08, 0.3, 0.78]),
  primitives: [
    shape("block", 0.04, 0.08, 0.14, 0.84, "soft"),
    shape("bar", 0.06, 0.14, 0.1, 0.02, "soft"),
    shape("bar", 0.06, 0.2, 0.1, 0.02, "soft"),
    shape("bar", 0.06, 0.26, 0.08, 0.02, "soft"),
    shape("block", 0.22, 0.08, 0.17, 0.17, "panel"),
    shape("block", 0.41, 0.08, 0.17, 0.17, "accent"),
    shape("block", 0.6, 0.08, 0.17, 0.17, "panel"),
    shape("block", 0.79, 0.08, 0.15, 0.17, "panel"),
    shape("chart", 0.22, 0.3, 0.5, 0.4, "accent"),
    shape("circle", 0.77, 0.32, 0.15, 0.24, "soft"),
    shape("bar", 0.22, 0.78, 0.72, 0.03, "soft"),
    shape("bar", 0.22, 0.85, 0.72, 0.03, "soft"),
    shape("bar", 0.22, 0.92, 0.72, 0.03, "soft")
  ],
  dimensions: [
    dim("240", 0.04, 0.045, 0.18, 0.045),
    dim("16", 0.39, 0.165, 0.41, 0.165),
    dim("320", 0.2, 0.3, 0.2, 0.7)
  ]
};

const phones: Composition = {
  guides: guides([0.07, 0.31, 0.69, 0.93], [0.08, 0.92]),
  primitives: [0.07, 0.38, 0.69].flatMap((x, index): Primitive[] => [
    shape("phone", x, 0.08, 0.24, 0.84, "panel"),
    index === 1
      ? shape("circle", x + 0.05, 0.16, 0.14, 0.22, "soft")
      : shape("image", x + 0.03, 0.16, 0.18, 0.22, "soft"),
    shape("bar", x + 0.03, 0.46, 0.16, 0.03, "soft"),
    shape("bar", x + 0.03, 0.52, 0.12, 0.02, "soft"),
    shape("button", x + 0.03, 0.8, 0.18, 0.07, index === 1 ? "outline" : "accent")
  ]),
  dimensions: [
    dim("390", 0.07, 0.05, 0.31, 0.05),
    dim("844", 0.035, 0.08, 0.035, 0.92),
    dim("12", 0.31, 0.5, 0.38, 0.5)
  ]
};

const poster: Composition = {
  guides: guides([0.2, 0.5, 0.8], [0.41, 0.7]),
  primitives: [
    shape("cube", 0.37, 0.2, 0.26, 0.42, "accent"),
    shape("ellipse", 0.26, 0.32, 0.48, 0.18, "outline"),
    shape("ellipse", 0.2, 0.24, 0.6, 0.34, "outline"),
    shape("circle", 0.72, 0.2, 0.05, 0.08, "soft"),
    shape("circle", 0.24, 0.46, 0.04, 0.065, "soft"),
    shape("bar", 0.34, 0.7, 0.32, 0.045, "soft"),
    shape("bar", 0.42, 0.78, 0.16, 0.025, "soft"),
    shape("bar", 0.4, 0.83, 0.2, 0.02, "soft"),
    shape("button", 0.43, 0.88, 0.14, 0.07, "accent"),
    shape("bar", 0.05, 0.12, 0.15, 0.02, "soft"),
    shape("bar", 0.05, 0.17, 0.12, 0.02, "soft"),
    shape("bar", 0.05, 0.22, 0.14, 0.02, "soft")
  ],
  dimensions: [
    dim("360", 0.2, 0.64, 0.8, 0.64),
    dim("45", 0.33, 0.2, 0.33, 0.62),
    dim("8", 0.34, 0.855, 0.66, 0.855)
  ]
};

/** Lines of nothing in particular. */
const neutral: Composition = {
  guides: guides([0.2, 0.8], [0.22, 0.78]),
  primitives: [
    shape("bar", 0.2, 0.22, 0.4, 0.045, "soft"),
    shape("bar", 0.2, 0.33, 0.6, 0.025, "soft"),
    shape("bar", 0.2, 0.39, 0.54, 0.025, "soft"),
    shape("bar", 0.2, 0.45, 0.58, 0.025, "soft"),
    shape("block", 0.2, 0.54, 0.28, 0.2, "panel"),
    shape("block", 0.52, 0.54, 0.28, 0.2, "panel"),
    shape("bar", 0.2, 0.8, 0.34, 0.025, "soft"),
    shape("bar", 0.2, 0.85, 0.24, 0.025, "soft")
  ],
  dimensions: [dim("640", 0.2, 0.185, 0.8, 0.185), dim("24", 0.48, 0.64, 0.52, 0.64)]
};

const documentSheet: Composition = {
  guides: guides([0.27, 0.73], [0.1, 0.9]),
  primitives: [
    shape("block", 0.27, 0.06, 0.46, 0.9, "panel"),
    shape("bar", 0.32, 0.13, 0.26, 0.045, "accent"),
    shape("bar", 0.32, 0.24, 0.36, 0.02, "soft"),
    shape("bar", 0.32, 0.29, 0.36, 0.02, "soft"),
    shape("bar", 0.32, 0.34, 0.3, 0.02, "soft"),
    shape("bar", 0.32, 0.45, 0.18, 0.03, "soft"),
    shape("bar", 0.32, 0.53, 0.36, 0.02, "soft"),
    shape("bar", 0.32, 0.58, 0.34, 0.02, "soft"),
    shape("bar", 0.32, 0.63, 0.36, 0.02, "soft"),
    shape("image", 0.32, 0.71, 0.36, 0.19, "soft")
  ],
  dimensions: [dim("210", 0.27, 0.035, 0.73, 0.035), dim("297", 0.24, 0.06, 0.24, 0.96)]
};

/** What the sketch is of: the output type the page was asked as; `unknown` claims nothing. */
export type PageKind =
  "unknown" | "website" | "slides" | "dashboard" | "screens" | "document" | "object";

const KIND_OF_OUTPUT_TYPE: Readonly<Record<string, PageKind>> = {
  website: "website",
  deck: "slides",
  dashboard: "dashboard",
  app_mockup: "screens",
  wireframe: "screens",
  document: "document",
  research: "document",
  resume: "document",
  html_email: "document",
  object_3d: "object"
};

export function pageKind(outputType: string | null | undefined): PageKind {
  return (outputType && KIND_OF_OUTPUT_TYPE[outputType]) || "unknown";
}

const mirrored = (composition: Composition): Composition => ({
  guides: composition.guides.map((guide) =>
    guide.axis === "vertical" ? { axis: guide.axis, position: 1 - guide.position } : guide
  ),
  primitives: composition.primitives.map((primitive) => ({
    ...primitive,
    rect: { ...primitive.rect, x: 1 - primitive.rect.x - primitive.rect.width }
  })),
  dimensions: composition.dimensions.map((mark) => ({
    label: mark.label,
    from: { x: 1 - mark.from.x, y: mark.from.y },
    to: { x: 1 - mark.to.x, y: mark.to.y }
  }))
});

const family = (base: Composition): readonly Composition[] => [base, mirrored(base)];

/** The layouts of each kind: the authored one and its mirror image, so every turn still morphs. */
export const COMPOSITIONS: Readonly<Record<PageKind, readonly Composition[]>> = {
  unknown: family(neutral),
  website: family(landing),
  slides: family(slides),
  dashboard: family(dashboard),
  screens: family(phones),
  document: family(documentSheet),
  object: family(poster)
};
