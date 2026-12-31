import type { AgentDiagnosticWords } from "./agent-diagnostic-text-types.js";

/** Diagnostic sentences and row status labels in the catalog language "zh-Hans". */
export const AGENT_DIAGNOSTIC_TEXT_ZH_HANS: AgentDiagnosticWords = {
  problems: {
    needs_trust: {
      text: "你还没有信任这个自动化。查看并信任它之后，它才能运行。",
      short: "请先在你的 {host} 上打开该自动化并信任它。"
    },
    model_no_endpoint: { text: "模型 {subject} 没有设置服务器地址。", short: "无法连接到模型。" },
    model_unreachable: { text: "无法连接到模型 {subject}。", short: "无法连接到模型。" },
    mcp_not_connected: { text: "{subject} 未连接。", short: "自动化所需的连接尚未连上。" },
    script_not_granted: {
      text: "无人值守时不允许运行命令 {subject}。",
      short: "无人值守时不允许运行该命令。请在你的 {host} 上允许它。"
    },
    folder_missing: {
      text: "文件夹 {subject} 不存在。",
      short: "自动化监视的某个文件夹缺失或无法读取。"
    },
    folder_unreadable: {
      text: "Mokun 无法读取文件夹 {subject}。",
      short: "自动化监视的某个文件夹缺失或无法读取。"
    },
    agent_busy: { text: "上一次运行仍在进行。" },
    lane_busy: { text: "另一个运行正在使用同一模型。" },
    queue_removed: { text: "这个排队中的运行在开始前已被移除。" },
    check_failed_again: {
      text: "检查 {subject} 在这次运行之后再次失败。",
      short: "有一项检查在这次运行之后再次失败。"
    },
    missed: { text: "到了预定时间，Mokun 未在运行。" },
    start_failed: { text: "无法开始运行。" }
  },
  unknown: "Mokun 现在无法启动这个自动化。",
  skippedMissed: "已跳过：到了预定时间，Mokun 未在运行。",
  skippedBusy: "已跳过：上一次运行仍在进行。",
  missedBecause: "已错过：{cause}",
  deliveryFailed: "无法将回答保存为文件：{detail}",
  deliveryFailedShort: "无法将回答保存为文件。",
  status: {
    waiting: "等待你处理",
    needs_trust: "需要你的信任",
    failed: "失败",
    paused: "已暂停",
    needs_fix: "需要修复",
    running: "正在运行",
    completed: "完成",
    cancelled: "已结束",
    idle: "尚未运行"
  }
};
