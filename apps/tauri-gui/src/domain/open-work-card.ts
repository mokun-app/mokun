import { isRecord } from "./is-record.js";

/** One line of an answer's still-open card; `status` is the language-free tone key. */
export interface OpenWorkCardItemView {
  status: string;
  statusLabel: string;
  text: string;
}

/**
 * The still-open note of a delivered answer, already in the UI language
 * (`openWorkCard` on an assistant message, runtime `open-work-card.ts`).
 */
export interface OpenWorkCardView {
  heading: string;
  items: OpenWorkCardItemView[];
  /** The rest of the list, counted. */
  more?: string;
}

/** A tolerant read: a malformed card is no card. */
export function readOpenWorkCard(value: unknown): OpenWorkCardView | undefined {
  if (!isRecord(value) || typeof value.heading !== "string" || !Array.isArray(value.items)) {
    return undefined;
  }
  const items: OpenWorkCardItemView[] = [];
  for (const item of value.items) {
    if (
      !isRecord(item) ||
      typeof item.status !== "string" ||
      typeof item.statusLabel !== "string" ||
      typeof item.text !== "string"
    ) {
      return undefined;
    }
    items.push({ status: item.status, statusLabel: item.statusLabel, text: item.text });
  }
  if (items.length === 0) return undefined;
  return {
    heading: value.heading,
    items,
    ...(typeof value.more === "string" && value.more.length > 0 ? { more: value.more } : {})
  };
}
