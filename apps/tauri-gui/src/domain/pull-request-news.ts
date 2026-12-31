/** `pullRequestNews` of a user-role row the runtime wrote, decoded tolerantly. */

import { isRecord } from "./is-record.js";

export type PullRequestNewsItem =
  | { kind: "check_failed"; name: string; url?: string }
  | {
      kind: "commented";
      author: string;
      text: string;
      url?: string;
      path?: string;
      line?: number;
    };

export interface PullRequestNewsView {
  number: number;
  url: string;
  items: PullRequestNewsItem[];
}

/** Only web addresses become links: the items carry other people's data. */
function webUrl(value: unknown): { url?: string } {
  return typeof value === "string" && /^https?:\/\//i.test(value) ? { url: value } : {};
}

function readItem(value: unknown): PullRequestNewsItem[] {
  if (!isRecord(value)) return [];
  if (value.kind === "check_failed" && typeof value.name === "string") {
    return [{ kind: "check_failed", name: value.name, ...webUrl(value.url) }];
  }
  if (value.kind !== "commented") return [];
  const { author, text, path, line } = value;
  if (typeof author !== "string" || typeof text !== "string") return [];
  return [
    {
      kind: "commented",
      author,
      text,
      ...webUrl(value.url),
      ...(typeof path === "string" && path ? { path } : {}),
      ...(typeof line === "number" && line > 0 ? { line } : {})
    }
  ];
}

export function readPullRequestNews(value: unknown): PullRequestNewsView | undefined {
  if (!isRecord(value) || typeof value.number !== "number") return undefined;
  const items = Array.isArray(value.items) ? value.items.flatMap(readItem) : [];
  return { number: value.number, url: typeof value.url === "string" ? value.url : "", items };
}

/** What the row shows of the sender's words, for the transcript search. */
export function pullRequestNewsText(news: PullRequestNewsView): string {
  return news.items
    .map((item) =>
      item.kind === "check_failed"
        ? item.name
        : [item.author, item.path ?? "", item.text].join("\n")
    )
    .join("\n");
}
