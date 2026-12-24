/**
 * Format controls of the selection bar, grouped by what is selected: shape
 * (switch outline, fill, border), text (size, marks, lists, shape text ink),
 * and connector (route, ends, weight, dash, label). Every control calls one
 * `Actions.format` patch, so one click is one undo step.
 */

import type {
  WhiteboardConnector,
  WhiteboardElement,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { WHITEBOARD_SHAPE_LABELS, WHITEBOARD_SHAPES } from "../whiteboard/whiteboard-shapes.js";
import type { Actions } from "./actions.js";
import { hasMark, holdsText, type FormatPatch } from "./commands-format.js";
import { h } from "./dom.js";
import { shapeIcon } from "./icons.js";
import { iconButton, palette, separator, type Popovers } from "./ui-kit.js";
import { fontPicker, linkButton } from "./ui-text-extras.js";

export interface FormatScope {
  actions: Actions;
  popovers: Popovers;
  spec: WhiteboardSpec;
  /** First selected element (drives which value shows as current). */
  first: WhiteboardElement | undefined;
  connector: WhiteboardConnector | undefined;
}

const TEXT_SIZES = [10, 12, 14, 16, 18, 24, 28, 36, 44, 64];

const CONNECTOR_WIDTHS: Array<{ label: string; width: number }> = [
  { label: "Thin", width: 1 },
  { label: "Regular", width: 2 },
  { label: "Bold", width: 4 },
  { label: "Heavy", width: 6 }
];

const BORDER_WIDTHS: Array<{ label: string; width: number }> = [
  { label: "None", width: 0 },
  { label: "Thin", width: 1 },
  { label: "Regular", width: 2 },
  { label: "Bold", width: 4 }
];

/** Round swatch button that opens a palette (a ring when it shows a border color). */
export function colorButton(
  scope: FormatScope,
  title: string,
  color: string | undefined,
  onPick: (hex: string) => void,
  ring = false
): HTMLButtonElement {
  const button: HTMLButtonElement = h(
    "button",
    {
      class: `wb-color-btn${ring ? " wb-ring-btn" : ""}`,
      title,
      attrs: { type: "button" },
      on: {
        click: (event) => {
          event.stopPropagation();
          scope.popovers.toggle(
            button,
            () => {
              const pop = h("div", { class: "wb-surface wb-pop" });
              pop.append(palette(color, onPick));
              return pop;
            },
            "above"
          );
        }
      }
    },
    h("span", {
      style: ring ? { borderColor: color ?? "#1a1a1a" } : { background: color ?? "#ffffff" }
    })
  );
  return button;
}

function segmented(
  items: Array<{ icon: string; title: string; active: boolean; run(): void }>
): HTMLDivElement {
  const group = h("div", { class: "wb-seg" });
  for (const item of items)
    group.append(iconButton(item.icon, item.title, () => item.run(), { active: item.active }));
  return group;
}

/**
 * A value picker as a button + board menu (not a native <select>): it looks
 * like the rest of the chrome and, unlike a select, never takes focus from a
 * text field being edited.
 */
function select(
  scope: FormatScope,
  title: string,
  options: Array<{ label: string; value: number }>,
  current: number,
  onChange: (value: number) => void
): HTMLButtonElement {
  const match = options.find((option) => Math.abs(option.value - current) < 0.5);
  const button: HTMLButtonElement = h(
    "button",
    {
      class: "wb-select",
      title,
      attrs: { type: "button" },
      on: {
        click: (event) => {
          event.stopPropagation();
          scope.popovers.toggle(
            button,
            () => {
              const menu = scope.popovers.menu(
                options.map((option) => ({
                  label: option.label,
                  checked: option === match,
                  run: () => onChange(option.value)
                }))
              );
              menu.classList.add("is-compact");
              return menu;
            },
            "above"
          );
        }
      }
    },
    h("span", { text: match?.label ?? String(Math.round(current)) }),
    h("span", { class: "wb-caret" })
  );
  return button;
}

/** Outline switcher, fill, and border for shapes (Miro's shape toolbar). */
export function shapeControls(scope: FormatScope): HTMLElement[] {
  const shape = scope.first?.kind === "shape" ? scope.first : undefined;
  if (!shape || shape.shape === "line") return [];
  const format = (patch: FormatPatch, key?: string) => scope.actions.format(patch, key);
  const switcher: HTMLButtonElement = iconButton(shapeIcon(shape.shape), "Shape", () => {
    scope.popovers.toggle(
      switcher,
      () => {
        const pop = h("div", { class: "wb-surface wb-pop wb-shape-grid" });
        for (const kind of WHITEBOARD_SHAPES) {
          if (kind === "line") continue;
          pop.append(
            iconButton(
              shapeIcon(kind),
              WHITEBOARD_SHAPE_LABELS[kind],
              () => {
                scope.popovers.close();
                format({ shapeKind: kind });
              },
              { active: kind === shape.shape }
            )
          );
        }
        return pop;
      },
      "above"
    );
  });
  const border: HTMLButtonElement = h(
    "button",
    {
      class: "wb-color-btn wb-ring-btn",
      title: "Border",
      attrs: { type: "button" },
      on: {
        click: (event) => {
          event.stopPropagation();
          scope.popovers.toggle(
            border,
            () => {
              const pop = h("div", { class: "wb-surface wb-pop wb-pop-col" });
              pop.append(
                h("div", { class: "wb-pop-label", text: "Border" }),
                segmented(
                  BORDER_WIDTHS.map((entry) => ({
                    icon: entry.width === 0 ? "close" : "border",
                    title: entry.label,
                    active: shape.strokeWidth === entry.width,
                    run: () => format({ strokeWidth: entry.width })
                  }))
                ),
                palette(shape.stroke, (hex) =>
                  format(
                    { stroke: hex, ...(shape.strokeWidth === 0 ? { strokeWidth: 2 } : {}) },
                    "stroke"
                  )
                )
              );
              return pop;
            },
            "above"
          );
        }
      }
    },
    h("span", { style: { borderColor: shape.strokeWidth > 0 ? shape.stroke : "transparent" } })
  );
  return [
    switcher,
    separator(),
    colorButton(scope, "Fill", shape.fill, (hex) => format({ color: hex }, "color")),
    border
  ];
}

/** Size, marks, and lists for anything holding text; ink color for shape text. */
export function textControls(scope: FormatScope): HTMLElement[] {
  const first = holdsText(scope.first) ? scope.first : undefined;
  const size = first ? (first.kind === "shape" ? (first.fontSize ?? 16) : first.fontSize) : 18;
  const out: HTMLElement[] = [
    fontPicker(scope),
    select(
      scope,
      "Text size",
      TEXT_SIZES.map((value) => ({ label: String(value), value })),
      size,
      (value) => scope.actions.format({ fontSize: value })
    )
  ];
  if (first?.kind === "shape") {
    out.push(
      colorButton(scope, "Text color", first.textColor ?? "#1a1a1a", (hex) =>
        scope.actions.format({ textColor: hex }, "text-color")
      )
    );
  }
  out.push(separator());
  for (const [mark, glyph, style] of [
    ["bold", "B", "font-weight:800"],
    ["italic", "I", "font-style:italic"],
    ["underline", "U", "text-decoration:underline"],
    ["strike", "S", "text-decoration:line-through"]
  ] as const) {
    const active = first ? hasMark(first, mark) : false;
    out.push(
      h("button", {
        class: `wb-glyph${active ? " is-active" : ""}`,
        title: mark[0]!.toUpperCase() + mark.slice(1),
        attrs: { type: "button", style },
        text: glyph,
        on: {
          click: (event) => {
            event.stopPropagation();
            scope.actions.toggleMark(mark);
          }
        }
      })
    );
  }
  out.push(
    linkButton(scope),
    iconButton("bullets", "Bulleted list", () => scope.actions.setList("bullet")),
    iconButton("numbers", "Numbered list", () => scope.actions.setList("number"))
  );
  return out;
}

/** Route, ends, weight, dash, and label for a connector. */
export function connectorControls(scope: FormatScope): HTMLElement[] {
  const connector = scope.connector;
  if (!connector) return [];
  const format = (patch: FormatPatch) => scope.actions.format(patch);
  const shape = connector.shape ?? "curved";
  return [
    colorButton(scope, "Color", connector.color, (hex) =>
      scope.actions.format({ color: hex }, "color")
    ),
    segmented([
      {
        icon: "curved",
        title: "Curved",
        active: shape === "curved",
        run: () => format({ connectorShape: "curved" })
      },
      {
        icon: "elbow",
        title: "Elbow",
        active: shape === "elbow",
        run: () => format({ connectorShape: "elbow" })
      },
      {
        icon: "straight",
        title: "Straight",
        active: shape === "straight",
        run: () => format({ connectorShape: "straight" })
      }
    ]),
    segmented([
      {
        icon: "endNone",
        title: "No arrowheads",
        active: connector.style === "line",
        run: () => format({ connectorStyle: "line" })
      },
      {
        icon: "endArrow",
        title: "Arrow",
        active: connector.style === "arrow",
        run: () => format({ connectorStyle: "arrow" })
      },
      {
        icon: "endBoth",
        title: "Arrows both ways",
        active: connector.style === "both",
        run: () => format({ connectorStyle: "both" })
      }
    ]),
    select(
      scope,
      "Line weight",
      CONNECTOR_WIDTHS.map((entry) => ({ label: entry.label, value: entry.width })),
      connector.width ?? 2,
      (value) => format({ connectorWidth: value })
    ),
    iconButton("dash", "Dashed", () => format({ connectorDash: !connector.dash }), {
      active: connector.dash === true
    }),
    iconButton("text", "Label", () => scope.actions.editSelection()),
    separator()
  ];
}
