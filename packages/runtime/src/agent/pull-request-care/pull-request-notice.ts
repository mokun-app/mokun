/** News of a pull request that no run works on: a line in its chat, and a mark where it waits for the user. */

import { randomUUID } from "node:crypto";

import type { NoticeArgsByKind } from "../../contracts/notice-types.js";
import type { AgentStore } from "../store/agent-store.js";
import type { PullRequestEvent } from "./pull-request-events.js";

/** Undefined for news that become a request. */
function noticeOf(
  number: number,
  event: PullRequestEvent
): NoticeArgsByKind["pull_request_care"] | undefined {
  switch (event.kind) {
    case "check_stuck":
      return {
        number,
        news: "stuck",
        checks: event.checks.map((check) => check.name).join(", ")
      };
    case "ready":
    case "conflict":
      return { number, news: event.kind };
    case "ended":
      return { number, news: event.how };
    default:
      return undefined;
  }
}

export function tellPullRequestNews(
  store: Pick<AgentStore, "applyNotice" | "setState">,
  number: number,
  event: PullRequestEvent
): void {
  const notice = noticeOf(number, event);
  if (!notice) return;
  store.applyNotice("pull_request_care", notice);
  const { news } = notice;
  if (news === "merged" || news === "closed" || news === "stopped") return;
  const waits = { ...notice, news, id: randomUUID() };
  store.setState((prev) => ({ ...prev, pullRequestWaits: waits }));
}
