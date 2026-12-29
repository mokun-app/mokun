/** The `edit` of `editDesignPage` as it arrives over IPC, checked; null when it is none. */

import type { DesignEdit, StyleEdit } from "../../design/design-edits.js";
import { parseDirectEdit } from "../../design/design-direct-edit.js";
import { parseSlideEdit } from "../../design/design-slide-edit.js";
import { isRecord } from "../../utils/unknown-record.js";
import { parseAttributeEdit, parseImageReplace, type ImageReplace } from "./design-image-stage.js";

/** A property → value map; null when it is none. */
export const stringMap = (value: unknown): Record<string, string> | null =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === "string")
    ? (value as Record<string, string>)
    : null;

function parseStyle(raw: Record<string, unknown>): StyleEdit | null {
  const props = stringMap(raw.props);
  if (typeof raw.selector !== "string" || !props) return null;
  const style: StyleEdit = { kind: "style", selector: raw.selector, props };
  if (raw.alike === undefined) return style;
  const previous = raw.previous === undefined ? {} : stringMap(raw.previous);
  return raw.alike === true && previous ? { ...style, alike: true, previous } : null;
}

export function parseDesignPageEdit(raw: unknown): DesignEdit | ImageReplace | null {
  if (!isRecord(raw)) return null;
  switch (raw.kind) {
    case "style":
      return parseStyle(raw);
    case "tokens": {
      const vars = stringMap(raw.vars);
      return vars ? { kind: "tokens", vars } : null;
    }
    case "tweak":
      return typeof raw.id === "string" &&
        (typeof raw.value === "string" ||
          typeof raw.value === "boolean" ||
          typeof raw.value === "number")
        ? { kind: "tweak", id: raw.id, value: raw.value }
        : null;
    case "text": {
      if (Array.isArray(raw.runs)) {
        const runs = raw.runs.map((run: unknown) =>
          isRecord(run) && typeof run.from === "string" && typeof run.to === "string"
            ? { from: run.from, to: run.to }
            : null
        );
        return typeof raw.selector === "string" &&
          runs.length > 0 &&
          runs.every((run) => run !== null)
          ? { kind: "text", selector: raw.selector, runs }
          : null;
      }
      return typeof raw.from === "string" && typeof raw.to === "string"
        ? {
            kind: "text",
            from: raw.from,
            to: raw.to,
            ...(typeof raw.selector === "string" ? { selector: raw.selector } : {})
          }
        : null;
    }
    case "notes":
      return typeof raw.slide === "number" &&
        Number.isInteger(raw.slide) &&
        raw.slide >= 0 &&
        typeof raw.notes === "string"
        ? { kind: "notes", slide: raw.slide, notes: raw.notes }
        : null;
    case "slides":
      return parseSlideEdit(raw);
    case "image":
      return parseImageReplace(raw);
    case "attribute":
      return parseAttributeEdit(raw);
    default:
      return parseDirectEdit(raw);
  }
}
