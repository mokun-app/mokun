import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "zh-Hans". */
export const AGENT_TRIGGER_TEXT_ZH_HANS: AgentTriggerWords = {
  everyHour: "每小时",
  everyHours: "每 {n} 小时",
  everyHoursRestart: "从 {time} 起每 {n} 小时（每天重新开始）",
  everyMinutes: "每 {n} 分钟",
  daily: "每天 {time}",
  weekdays: "工作日 {time}",
  weekly: "每{days} {time}",
  once: "{date} {time} 一次",
  monthly: "每月 {day} 日 {time}",
  monthlyWhereExists: "每月 {day} 日（仅限有该日的月份）{time}",
  custom: "自定义计划：{expr}",
  folderPattern: "{folder} 中的新 {pattern}",
  folderAny: "{folder} 中的新文件",
  recursive: "（包括子文件夹）",
  separator: "、",
  lastSeparator: "和"
};
