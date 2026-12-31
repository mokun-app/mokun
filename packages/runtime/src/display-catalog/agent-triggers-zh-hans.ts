import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "zh-Hans". */
export const AGENT_TRIGGER_TEXT_ZH_HANS: AgentTriggerWords = {
  everyHour: "每小时",
  everyHours: "每 {n} 小时",
  everyHoursRestart: "从 {time} 起每 {n} 小时（每天重置）",
  everyMinutes: "每 {n} 分钟",
  daily: "每天 {time}",
  weekdays: "工作日 {time}",
  weekly: "每{days} {time}",
  once: "{date} {time}（仅一次）",
  monthly: "每月 {day} 日 {time}",
  monthlyWhereExists: "每月 {day} 日 {time}（无该日的月份跳过）",
  custom: "自定义计划：{expr}",
  folderPattern: "{folder} 中新增的 {pattern}",
  folderAny: "{folder} 中新增的文件",
  recursive: "（含子文件夹）",
  pullRequest: {
    name: "拉取请求：",
    opened: "新建",
    checkFailed: "检查失败",
    commented: "有评论",
    mine: "（仅限我的）"
  },
  separator: "、",
  lastSeparator: "和"
};
