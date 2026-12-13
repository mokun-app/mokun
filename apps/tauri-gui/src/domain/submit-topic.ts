/**
 * What the last submit is about (runtime `submitTopic`, read from the
 * submit's structure and calibrated views — `agent/presentation/submit-topic.ts`).
 * The composer placeholder and the "working…" line pick their phrase pool by
 * it; this client never reads the user's words for that.
 */

export type SubmitTopic = "bug" | "research" | "data" | "plan" | "explain";

const TOPICS: readonly SubmitTopic[] = ["bug", "research", "data", "plan", "explain"];

export function readSubmitTopic(raw: unknown): SubmitTopic | null {
  return TOPICS.find((topic) => topic === raw) ?? null;
}
