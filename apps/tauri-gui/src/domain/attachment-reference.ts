/**
 * A picked context reference instead of a file — runtime
 * `StoreAttachmentReference` (the browser pane's element picker). Composer
 * and user-message chips render it as a reference capsule; the files catalog
 * never lists it.
 */

import { isRecord } from "./is-record.js";

export interface AttachmentReferenceView {
  kind: "browser_element";
  url: string;
  title?: string;
  tag: string;
  selector: string;
  role?: string;
  name?: string;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** Tolerant read; null for anything that is not a browser-element reference. */
export function readAttachmentReference(value: unknown): AttachmentReferenceView | null {
  if (!isRecord(value) || value.kind !== "browser_element") return null;
  const url = text(value.url);
  const tag = text(value.tag);
  const selector = text(value.selector);
  if (!url || !tag || !selector) return null;
  const view: AttachmentReferenceView = { kind: "browser_element", url, tag, selector };
  const title = text(value.title);
  const role = text(value.role);
  const name = text(value.name);
  if (title) view.title = title;
  if (role) view.role = role;
  if (name) view.name = name;
  return view;
}

/** Hover text: page title, URL and selector, one per line. */
export function attachmentReferenceDetail(reference: AttachmentReferenceView): string {
  return [reference.title, reference.url, reference.selector].filter(Boolean).join("\n");
}
