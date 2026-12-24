import { isRecord } from "../../utils/unknown-record.js";

/**
 * Spec shapes on the frozen wire — a renderer's deep spec as one shape line,
 * not as a nested JSON schema.
 *
 * A renderer's spec parameter (slides, sheets, a document) as a JSON schema
 * makes every field a `{"type": …, "description": …}` object. The same
 * contract written as a shape —
 * `[{layout: "title"|"bullets", title?: string /*Main heading.*\/, …}]` —
 * keeps every key, enum value, required marker and (already shortened) field
 * description at roughly half the tokens, the form create_document
 * always carried its own in. The parameter itself becomes
 * an open container, so an order-enforcing grammar no longer constrains the
 * inner keys; the renderers normalize what arrives and report what they drop.
 *
 * One source: the shape is rendered at freeze time from the tool's own
 * definition, so it cannot drift from the handler's contract. A sub-shape that
 * repeats inside one tool (a patch item carrying the same sheet as `sheets[]`)
 * is written once and referenced by its first path.
 */
export const SHAPE_RENDERED_PARAMETERS: Readonly<Record<string, readonly string[]>> = {
  create_presentation: ["slides", "theme", "patch", "sections"],
  create_spreadsheet: ["sheets", "patch", "theme", "properties"],
  create_document: ["patch", "theme", "properties", "header", "footer"],
  workspace_browser_verify: [
    "evaluate",
    "seed_evaluate",
    "click",
    "fill",
    "post_click_evaluate",
    "keyboard"
  ],
  workplan: ["steps", "slice", "slices"],
  create_inline_widget: ["columns", "metrics"],
  request_user_input: ["questions"],
  browser: ["target", "to", "region", "viewport", "options", "steps"]
};

/** Written between a parameter's lead prose and its rendered shape. */
const SHAPE_MARKER = "Shape: ";

/** Shorter sub-shapes are cheaper to repeat than to reference. */
const MIN_REFERENCED_SHAPE_CHARS = 40;

interface ShapeContext {
  /** Reference-free shape → the path it was first written at. */
  seen: Map<string, string>;
  /** Read a description that already carries its shape as the type, not as a note. */
  readShaped: boolean;
}

/** `raw` is the full shape (the identity), `out` the text with repeats referenced. */
interface RenderedShape {
  raw: string;
  out: string;
}

function scalarShape(schema: Record<string, unknown>): string {
  if (schema.type === "integer") return "number";
  return typeof schema.type === "string" ? schema.type : "any";
}

/** Lead prose and shape of a description written by `applySpecShapes`. */
function splitShapedDescription(description: string): { lead: string; shape: string } | undefined {
  const marker = description.match(/(?:^|\s)Shape: /);
  if (marker?.index === undefined) return undefined;
  const shape = description.slice(marker.index + marker[0].length).trim();
  return shape ? { lead: description.slice(0, marker.index).trim(), shape } : undefined;
}

function renderAlternatives(
  branches: readonly unknown[],
  separator: string,
  at: string,
  ctx: ShapeContext
): RenderedShape {
  const raw: string[] = [];
  const out: string[] = [];
  for (const [index, branch] of branches.entries()) {
    const rendered = renderShape(branch, `${at}|${index}`, ctx);
    raw.push(rendered.raw);
    out.push(rendered.out);
  }
  return referenceRepeat({ raw: raw.join(separator), out: out.join(separator) }, at, ctx);
}

function renderShape(schema: unknown, at: string, ctx: ShapeContext): RenderedShape {
  if (!isRecord(schema)) return { raw: "any", out: "any" };
  if (Array.isArray(schema.enum)) {
    const values = schema.enum.map((v) => JSON.stringify(v)).join("|");
    return { raw: values, out: values };
  }
  const alternatives = [schema.oneOf, schema.anyOf].find(
    (branches): branches is unknown[] => Array.isArray(branches) && branches.length > 0
  );
  if (alternatives) return renderAlternatives(alternatives, " | ", at, ctx);
  if (Array.isArray(schema.type) && schema.type.length > 0) {
    const { type: types, ...rest } = schema;
    return renderAlternatives(
      (types as unknown[]).map((type) => ({ ...rest, type })),
      "|",
      at,
      ctx
    );
  }
  if (schema.type === "array") {
    if (!isRecord(schema.items)) return { raw: "[…]", out: "[…]" };
    const item = renderShape(schema.items, `${at}[]`, ctx);
    return { raw: `[${item.raw}]`, out: `[${item.out}]` };
  }
  if (schema.type !== "object" && !isRecord(schema.properties)) {
    const scalar = scalarShape(schema);
    return { raw: scalar, out: scalar };
  }
  const properties = isRecord(schema.properties) ? Object.entries(schema.properties) : [];
  if (properties.length === 0) return { raw: "{…}", out: "{…}" };
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const raw: string[] = [];
  const out: string[] = [];
  for (const [key, child] of properties) {
    const text = isRecord(child) && typeof child.description === "string" ? child.description : "";
    const shaped = ctx.readShaped ? splitShapedDescription(text) : undefined;
    const note = (shaped ? shaped.lead : text).trim();
    const description = note ? ` /*${note.replace(/\*\//g, "* /")}*/` : "";
    const label = `${key}${required.has(key) ? "" : "?"}: `;
    const rendered = shaped
      ? { raw: shaped.shape, out: shaped.shape }
      : renderShape(child, at ? `${at}.${key}` : key, ctx);
    raw.push(`${label}${rendered.raw}${description}`);
    out.push(`${label}${rendered.out}${description}`);
  }
  return referenceRepeat({ raw: `{${raw.join(", ")}}`, out: `{${out.join(", ")}}` }, at, ctx);
}

/** The first occurrence of a long shape is written out, later ones name its path. */
function referenceRepeat(shape: RenderedShape, at: string, ctx: ShapeContext): RenderedShape {
  if (shape.raw.length < MIN_REFERENCED_SHAPE_CHARS) return shape;
  const first = ctx.seen.get(shape.raw);
  if (first) return { raw: shape.raw, out: `<same as ${first}>` };
  ctx.seen.set(shape.raw, at);
  return shape;
}

/**
 * A tool's whole parameter object as one shape line, in the same notation —
 * for a transport that carries the catalog as prose and no schema. Repeats
 * are referenced by path within this one tool.
 */
export function renderParameterShape(parameters: Record<string, unknown>): string {
  if (!isRecord(parameters.properties) || Object.keys(parameters.properties).length === 0) {
    return "{}";
  }
  return renderShape(parameters, "", { seen: new Map(), readShaped: true }).out;
}

/** The open container that replaces a shape-rendered parameter on the wire. */
function openContainer(
  schema: Record<string, unknown>,
  description: string
): Record<string, unknown> {
  if (schema.type === "array") {
    const items = isRecord(schema.items) ? schema.items : undefined;
    if (items && Array.isArray(items.oneOf)) return { type: "array", items: {}, description };
    const itemType =
      items &&
      typeof items.type === "string" &&
      items.type !== "object" &&
      !isRecord(items.properties)
        ? items.type
        : "object";
    return { type: "array", items: { type: itemType }, description };
  }
  return { type: "object", description };
}

/**
 * Replace the listed spec parameters of one tool with shape-described open
 * containers. Runs on parameters whose descriptions are already shortened.
 */
export function applySpecShapes(
  toolName: string,
  parameters: Record<string, unknown>
): Record<string, unknown> {
  const listed = SHAPE_RENDERED_PARAMETERS[toolName];
  const properties = isRecord(parameters.properties) ? parameters.properties : undefined;
  if (!listed || !properties) return parameters;
  const ctx: ShapeContext = { seen: new Map(), readShaped: false };
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(properties)) {
    if (!listed.includes(key) || !isRecord(child)) {
      next[key] = child;
      continue;
    }
    const shape = renderShape(child, key, ctx).out;
    const lead = typeof child.description === "string" ? child.description.trim() : "";
    next[key] = openContainer(child, `${lead ? `${lead} ` : ""}${SHAPE_MARKER}${shape}`);
  }
  return { ...parameters, properties: next };
}
