/**
 * The unsaved look of a spacing or resize gesture: declarations per selector in
 * one `<style>` of the shown document only (the saved file is written by the
 * runtime). The host's next `setPreviewStyles` carries the saved rules and
 * replaces it.
 */

const PREVIEW_ID = "mokun-direct-edit-preview";

export type Preview = Map<string, Record<string, string>>;

export const copyPreview = (preview: Preview): Preview =>
  new Map([...preview].map(([selector, props]) => [selector, { ...props }]));

export function renderPreview(doc: Document, preview: Preview): void {
  let el = doc.getElementById(PREVIEW_ID);
  if (preview.size === 0) {
    el?.remove();
    return;
  }
  if (!el) {
    el = doc.createElement("style");
    el.id = PREVIEW_ID;
    (doc.head || doc.documentElement).appendChild(el);
  }
  el.textContent = [...preview]
    .map(
      ([selector, props]) =>
        `${selector} { ${Object.entries(props)
          .map(([name, value]) => `${name}: ${value} !important;`)
          .join(" ")} }`
    )
    .join(" ");
}
