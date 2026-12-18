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

const AGAIN = "如需尝试其他方法，请继续。";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "无效的工具调用输出";
    case "repetitive_output":
      return "重复输出";
    case "forbidden_write_paths":
      return "流式输出中的禁止写入路径";
    case "fabricated_tool_results":
      return "虚构的工具结果";
    case "tool_call_json":
      return "无效的工具调用 JSON";
    case "context_window_full":
      return "没有回复空间的上下文窗口";
    case "provider_transport":
      return "与提供商的连接中断";
    case "provider_rate_limit":
      return "提供商的速率限制";
    case "provider_rejection":
      return "提供商拒绝了请求";
    case "cutoff_calls":
      return `被截断的 ${c.tool} 调用`;
    case "truncated_writes":
      return c.path ? `对 ${c.path} 的截断写入` : "对目标文件的截断写入";
  }
}

export const HARNESS_BLOCKS_ZH_HANS: HarnessBlockCatalog = {
  stop: stopLines({
    verification_failing: (a) =>
      withCount(
        a,
        "attempts",
        (n) => `验证在 ${n} 次尝试后仍然失败——不声明已完成。如需进一步修复，请在下一条消息中继续。`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) => `交付物在 ${n} 次重试后仍不完整，Mokun 已停止，且未声明完成。`
      ),
    project_hook: () => "项目钩子阻止了继续执行，Mokun 已停止。",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `已达到最大轮次数（${n}）。\n\n工作已暂停，并未失败。我在发起下一次模型调用之前干净地停了下来。\n让我继续，我会从项目的当前状态接着做，只重新读取下一步所需的文件。`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(a, (c) => `Mokun 已停止：反复出现${cause(c)}，恢复机制无法解决。`),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun 在对 ${stopText(a, "tool") ?? "同一工具调用"} 进行 ${n} 次重复恢复尝试后已暂停。${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(a, "limit", (n) => `Mokun 在 ${n} 次重复的推理/工具循环后已暂停。${AGAIN}`),
    empty_responses: (a) =>
      withCount(a, "count", (n) => `Mokun 在 ${n} 次空响应后已暂停。如需重试，请继续。`),
    guard_rejections: (a) =>
      withCount(a, "limit", (n) => `${n} 批工具调用被安全或范围检查拒绝，Mokun 已暂停。${AGAIN}`),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `Mokun 在连续 ${failures} 批工具调用失败并进行 ${attempts} 次恢复尝试后已暂停。${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `无法将工具 ${tools} 恢复到当前可用工具中（刷新预算已用尽），Mokun 已暂停。如需使用当前可用的工具重试，请继续。`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "回答在输出上限处被截断。如需其余内容，请让 Mokun 继续。"
      : `运行已取消；已停止 ${n.count} 个正在运行的 shell 命令。`,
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
