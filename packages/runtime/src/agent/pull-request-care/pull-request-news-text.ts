import type { PullRequestNews } from "../../contracts/store-message.js";

/** The news in plain lines, for whatever shows a chat without drawing `pullRequestNews` itself. */
export function pullRequestNewsText(news: PullRequestNews): string {
  return news.items
    .map((item) =>
      item.kind === "check_failed"
        ? `Check failed in #${news.number}: ${item.name}`
        : `${item.author} commented on #${news.number}: ${item.text}`
    )
    .join("\n");
}
