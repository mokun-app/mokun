import type { ColorScope } from "./colors.js";
import type { RenderEnv } from "./env.js";
import type { Inherited } from "./placeholders.js";
import { mergeParaProps, readLevel, type ParaProps } from "./text-model.js";
import { at, attr, boolAttr, firstChild, numAttr, type XmlElement } from "./xml.js";

/**
 * The inheritance chain of a shape's text, lowest first: presentation default
 * text style, the master's style for the placeholder's kind, the master
 * placeholder's list style, the layout placeholder's, the shape's own. A
 * paragraph's own properties and a run's apply on top (`text.ts`).
 */

/** One layer of a chain: a list style element, or properties a shape's `p:style` or a table style supplies. */
export type TextLayer = XmlElement | ParaProps;

const isElement = (layer: TextLayer): layer is XmlElement => "children" in layer;

/**
 * The layers a shape's text inherits, lowest first. `styled` (the text color of
 * a `p:style` font reference) sits right above the presentation default: it
 * beats the default and anything a list style states.
 */
export function listStyleChain(
  shape: XmlElement,
  inherited: Inherited | undefined,
  env: RenderEnv,
  styled?: ParaProps
): TextLayer[] {
  const layers: Array<TextLayer | undefined> = [env.defaultText, styled];
  if (inherited) {
    layers.push(env.masterText[inherited.style]);
    layers.push(at(inherited.master, "txBody/lstStyle"), at(inherited.layout, "txBody/lstStyle"));
  }
  layers.push(at(shape, "txBody/lstStyle"));
  return layers.filter((layer): layer is TextLayer => layer !== undefined);
}

/** The properties paragraph level `lvl` starts from. */
export function levelBase(chain: readonly TextLayer[], lvl: number, colors: ColorScope): ParaProps {
  return chain.reduce<ParaProps>(
    (merged, layer) =>
      mergeParaProps(merged, isElement(layer) ? readLevel(layer, lvl, colors) : layer),
    {}
  );
}

export interface BodyProps {
  /** EMU. */
  insets: { left: number; top: number; right: number; bottom: number };
  anchor: "t" | "ctr" | "b";
  anchorCenter: boolean;
  wrap: boolean;
  vertical?: string;
  autofit?: "norm" | "shape";
}

/**
 * Insets of a text body without `bodyPr` attributes: 0.1 in left and right, 0.05 in top and bottom.
 * @provenance external
 */
const DEFAULT_INSETS = { left: 91_440, top: 45_720, right: 91_440, bottom: 45_720 };

/** `bodyPr` attributes: the shape's over the layout placeholder's over the master's. */
export function readBody(shape: XmlElement, inherited: Inherited | undefined): BodyProps {
  const sources = [
    at(inherited?.master, "txBody/bodyPr"),
    at(inherited?.layout, "txBody/bodyPr"),
    at(shape, "txBody/bodyPr")
  ];
  const pick = <T>(read: (body: XmlElement) => T | undefined): T | undefined =>
    sources.reduce<T | undefined>(
      (found, body) => (body ? (read(body) ?? found) : found),
      undefined
    );
  const anchor = pick((body) => attr(body, "anchor"));
  const wrap = pick((body) => attr(body, "wrap"));
  const fit = sources.reduceRight<XmlElement | undefined>(
    (found, body) =>
      found ?? (body && (firstChild(body, "normAutofit") ?? firstChild(body, "spAutoFit"))),
    undefined
  );
  const vertical = pick((body) => attr(body, "vert"));
  return {
    insets: {
      left: pick((body) => numAttr(body, "lIns")) ?? DEFAULT_INSETS.left,
      top: pick((body) => numAttr(body, "tIns")) ?? DEFAULT_INSETS.top,
      right: pick((body) => numAttr(body, "rIns")) ?? DEFAULT_INSETS.right,
      bottom: pick((body) => numAttr(body, "bIns")) ?? DEFAULT_INSETS.bottom
    },
    anchor: anchor === "ctr" ? "ctr" : anchor === "b" ? "b" : "t",
    anchorCenter: pick((body) => boolAttr(body, "anchorCtr")) ?? false,
    wrap: wrap !== "none",
    ...(vertical && vertical !== "horz" ? { vertical } : {}),
    ...(fit
      ? { autofit: fit.name.endsWith("normAutofit") ? ("norm" as const) : ("shape" as const) }
      : {})
  };
}
