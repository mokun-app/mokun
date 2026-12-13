import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "ja". */
export const AGENT_TRIGGER_TEXT_JA: AgentTriggerWords = {
  everyHour: "1 時間ごと",
  everyHours: "{n} 時間ごと",
  everyHoursRestart: "{time} から {n} 時間ごと（毎日やり直し）",
  everyMinutes: "{n} 分ごと",
  daily: "毎日 {time}",
  weekdays: "平日 {time}",
  weekly: "毎週{days} {time}",
  once: "{date} {time} に 1 回",
  monthly: "毎月 {day} 日 {time}",
  monthlyWhereExists: "毎月 {day} 日（その日がある月のみ） {time}",
  custom: "カスタムスケジュール：{expr}",
  folderPattern: "{folder} の新しい {pattern}",
  folderAny: "{folder} の新しいファイル",
  recursive: "（サブフォルダを含む）",
  separator: "、",
  lastSeparator: "、"
};
