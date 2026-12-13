/** Metadata and form ops of the portable PDF engine. */

import { asScalarString } from "../../utils/unknown-record.js";
import type { PdfOpRun, Raw } from "./pdf-lib-common.js";

/** Set the document information fields the op names. */
export function opSetMetadata({ doc, op, fail, changes }: PdfOpRun): void {
  const set: string[] = [];
  if (typeof op.title === "string") {
    doc.setTitle(op.title);
    set.push("title");
  }
  if (typeof op.author === "string") {
    doc.setAuthor(op.author);
    set.push("author");
  }
  if (typeof op.subject === "string") {
    doc.setSubject(op.subject);
    set.push("subject");
  }
  if (typeof op.keywords === "string") {
    doc.setKeywords(op.keywords.split(/\s*,\s*/));
    set.push("keywords");
  }
  if (set.length) changes.push(`metadata set: ${set.join(", ")}`);
  else fail("set_metadata needs title, author, subject or keywords");
}

/** Fill form fields by name. */
export function opFillForm({ doc, op, fail, changes }: PdfOpRun): void {
  const values = op.values && typeof op.values === "object" ? (op.values as Raw) : {};
  const form = doc.getForm();
  const fields = form.getFields();
  if (!fields.length) {
    fail("the PDF has no form fields (XFA forms are not supported)");
    return;
  }
  const names = fields.map((f) => f.getName());
  const filled: string[] = [];
  for (const field of fields) {
    const key = field.getName();
    if (!(key in values)) continue;
    const raw = values[key];
    const text = typeof raw === "string" ? raw : asScalarString(raw);
    const kind = field.constructor.name;
    if (kind === "PDFTextField") form.getTextField(key).setText(text);
    else if (kind === "PDFCheckBox") {
      const box = form.getCheckBox(key);
      if (["true", "yes", "ja", "1", "x", "on", "checked"].includes(text.toLowerCase()))
        box.check();
      else box.uncheck();
    } else if (kind === "PDFDropdown") form.getDropdown(key).select(text);
    else if (kind === "PDFRadioGroup") form.getRadioGroup(key).select(text);
    else if (kind === "PDFOptionList") form.getOptionList(key).select(text);
    else continue;
    filled.push(key);
  }
  if (filled.length) changes.push(`filled ${filled.length} field(s): ${filled.join(", ")}`);
  const unknown = Object.keys(values)
    .filter((key) => !names.includes(key))
    .sort();
  if (unknown.length)
    fail(`unknown field(s) ${unknown.join(", ")} — fields are: ${names.sort().join(", ")}`);
  return;
}
