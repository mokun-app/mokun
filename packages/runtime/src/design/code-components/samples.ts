import type { ComponentProp } from "../design-system-components.js";
import type { RenderRequest } from "./render.js";

/**
 * Props a component is shown with, from what its source declares: `children`
 * always (the component's own name as text), every required prop by its type —
 * a literal union its first value, a string its own name, a number 1, a flag
 * false, a list empty — and, for the first prop that is a union of 2+ string
 * literals, one more variant per value. A required prop of any other type is
 * left unset: the component either copes or is described instead of rendered.
 */

/**
 * Values of the variant prop shown beside the default render.
 * @provenance cap
 */
const MAX_VARIANT_VALUES = 5;

function requiredValue(prop: ComponentProp): unknown {
  if (prop.values && prop.values.length > 0) return prop.values[0];
  const type = (prop.type ?? "").trim();
  if (type === "string") return prop.name;
  if (type === "number") return 1;
  if (type === "boolean") return false;
  if (/\[\]$|^Array<|^ReadonlyArray</.test(type)) return [];
  return undefined;
}

/** The base props and the render request for a component. */
export function renderRequest(
  key: string,
  name: string,
  props: readonly ComponentProp[]
): RenderRequest {
  const base: Record<string, unknown> = { children: name };
  for (const prop of props) {
    if (!prop.required || prop.name === "children") continue;
    const value = requiredValue(prop);
    if (value !== undefined) base[prop.name] = value;
  }
  const variantProp = props.find((prop) => (prop.values?.length ?? 0) >= 2);
  const variants: RenderRequest["variants"] = [{ label: null, props: base }];
  const fallback = variantProp?.default?.replace(/^['"]|['"]$/g, "");
  for (const value of variantProp?.values?.slice(0, MAX_VARIANT_VALUES) ?? []) {
    if (!variantProp || value === fallback || value === base[variantProp.name]) continue;
    variants.push({
      label: `${variantProp.name}=${value}`,
      props: { ...base, [variantProp.name]: value }
    });
  }
  return { key, variants };
}
