/** Harness blocks (stop lines, still-open note) in Simplified Chinese (display catalog). */

import type { StreamStopCause } from "../../harness-stop.js";
import {
  stopLines,
  stopText,
  withCount,
  withCounts,
  withStreamCause,
  type HarnessBlockCatalog
} from "./harness-block-catalog-types.js";

const AGAIN = "如需尝试其他方案，请继续。";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "无效的工具调用输出";
    case "repetitive_output":
      return "重复输出";
    case "forbidden_write_paths":
      return "流式输出中出现禁止写入的路径";
    case "fabricated_tool_results":
      return "伪造的工具结果";
    case "tool_call_json":
      return "无效的工具调用 JSON";
    case "context_window_full":
      return "上下文窗口已满、无回复空间";
    case "provider_transport":
      return "与提供商的连接中断";
    case "provider_rate_limit":
      return "提供商速率限制";
    case "provider_rejection":
      return "提供商拒绝请求";
    case "cutoff_calls":
      return `${c.tool} 调用中断`;
    case "truncated_writes":
      return c.path ? `${c.path} 写入中断` : "目标文件写入中断";
  }
}

export const HARNESS_BLOCKS_ZH_HANS: HarnessBlockCatalog = {
  stop: stopLines({
    verification_failing: (a) =>
      withCount(
        a,
        "attempts",
        (n) =>
          `经过 ${n} 次尝试后验证仍未通过，暂未标记为完成。如需继续修复，请在下一条消息中告知。`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) => `经过 ${n} 次重试后交付物仍不完整，Mokun 已停止，且未标记为完成。`
      ),
    project_hook: () => "项目钩子阻止了后续执行，Mokun 已停止。",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `已达到最大轮次数（${n}）。\n\n当前工作已暂停，并非失败。我在发起下一次模型调用前已妥善停止。\n如需继续，直接告诉我即可；我会接着项目当前状态继续推进，仅重新读取下一步所需的文件。`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(a, (c) => `Mokun 已停止：反复出现${cause(c)}，且自动恢复未能解决。`),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun 对 ${stopText(a, "tool") ?? "同一工具调用"} 反复尝试恢复 ${n} 次后已暂停。${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(a, "limit", (n) => `Mokun 在陷入 ${n} 次重复的推理/工具循环后已暂停。${AGAIN}`),
    empty_responses: (a) =>
      withCount(a, "count", (n) => `Mokun 连续收到 ${n} 次空响应后已暂停。如需重试，请继续。`),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) => `由于连续 ${n} 批工具调用未通过安全或范围检查，Mokun 已暂停。${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `Mokun 在连续 ${failures} 批工具调用失败并尝试恢复 ${attempts} 次后已暂停。${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `无法将工具 ${tools} 恢复到当前可用列表（刷新次数已用尽），Mokun 已暂停。如需改用当前可用的工具重试，请继续。`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "回答达到输出长度上限而中断。如需其余内容，请让 Mokun 继续。"
      : `运行已取消，同时已停止 ${n.count} 个正在运行的 Shell 命令。`,
  openWork: {
    heading: "本次回答后仍未完成",
    more: (n) => `…另有 ${n} 项`,
    status: {
      pending: "待办",
      in_progress: "进行中",
      completed: "已完成",
      cancelled: "已取消",
      unverified: "未检查"
    }
  }
};
