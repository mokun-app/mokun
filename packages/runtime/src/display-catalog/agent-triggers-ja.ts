import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "ja". */
export const AGENT_TRIGGER_TEXT_JA: AgentTriggerWords = {
  everyHour: "1 時間ごと",
  everyHours: "{n} 時間ごと",
  everyHoursRestart: "{time} から {n} 時間ごと（毎日リセット）",
  everyMinutes: "{n} 分ごと",
  daily: "毎日 {time}",
  weekdays: "平日 {time}",
  weekly: "毎週{days} {time}",
  once: "{date} {time}（1 回のみ）",
  monthly: "毎月 {day} 日 {time}",
  monthlyWhereExists: "毎月 {day} 日 {time}（該当する日がある月のみ）",
  custom: "カスタムスケジュール：{expr}",
  folderPattern: "{folder} 内の新しい {pattern}",
  folderAny: "{folder} 内の新しいファイル",
  recursive: "（サブフォルダを含む）",
  pullRequest: {
    name: "プルリクエスト：",
    opened: "オープン",
    checkFailed: "チェック失敗",
    commented: "コメント",
    mine: "（自分のもののみ）"
  },
  separator: "、",
  lastSeparator: "、"
};
