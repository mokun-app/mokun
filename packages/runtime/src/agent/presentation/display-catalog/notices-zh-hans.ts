/** Notice texts in Simplified Chinese (display catalog). */

import { displayInline } from "../../../skills/skill-hook-display.js";
import {
  checkpointParts,
  compactedCount,
  consentParts,
  discardParts,
  migrationFailedParts,
  newerDatabaseParts,
  portBusyParts,
  signInParts,
  setAsideParts,
  sessionParts,
  startFailedParts,
  textArg,
  withTexts,
  type NoticeCatalog,
  type StartFailedTitles,
  scriptBlock,
  scriptResultParts,
  sessionRequestParts
} from "./notice-catalog-types.js";
import { renderStepPhrase } from "./step-phrases.js";

const START_FAILED: StartFailedTitles = {
  stream: "消息未能启动",
  queued_message: "排队的消息未能启动",
  session_message: "来自其他会话的消息未能启动",
  side_task: "建议的任务未能启动",
  brief: "设计需求尚未发送",
  brief_files: "未附加到设计需求"
};

export const NOTICES_ZH_HANS: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(a, ["hooks"], ({ hooks }) => `钩子未能运行——其检查没有执行\n${hooks}`),
  hook_blocked_prompt: (a) =>
    withTexts(a, ["reason"], ({ reason }) => `项目钩子拦截了该消息：${reason}`) ??
    "项目钩子拦截了该消息。",
  hook_blocked_steer: (a) =>
    withTexts(a, ["reason"], ({ reason }) => `项目钩子拦截了立即发送的消息：${reason}`) ??
    "项目钩子拦截了立即发送的消息。",
  hook_message: (a) => withTexts(a, ["message"], ({ message }) => `项目钩子：${message}`),
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "提问展示该软件包之后，软件包发生了变化"
        : p.reason === "unpinnable"
          ? `Mokun 无法固定该软件包（${p.detail}）`
          : `Mokun 无法复制该软件包（${p.detail}）`;
    return `技能“${displayInline(p.skill, 120)}”：其钩子保持关闭——${displayInline(why, 400)}。未批准任何内容；下次激活该技能时 Mokun 会再次询问。`;
  },
  start_failed: (a) => {
    const p = startFailedParts(a);
    return p && `${START_FAILED[p.source]}：${p.detail}`;
  },
  run_failed: (a) => renderStepPhrase("zh-Hans", a.copy) ?? textArg(a, "detail"),
  turn_discarded: (a) => {
    const p = discardParts(a);
    if (!p) return undefined;
    if (p.variant === "reason") return renderStepPhrase("zh-Hans", p.copy) ?? p.reason;
    if (p.variant === "provider_retry") {
      const lead = {
        stream_dropped: "与提供商的连接已中断",
        rate_limited: "已达到提供商的请求频率上限",
        not_serving: "提供商没有响应"
      }[p.failure];
      return `${lead}。Mokun 将在 ${p.seconds} 秒后重试（第 ${p.attempt}/${p.limit} 次）。`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `提供商要求在下一次请求前等待 ${p.seconds} 秒，超过了 Mokun 最多等待的 ${p.maxSeconds} 秒。`;
    }
    if (p.variant === "retrying") return `Mokun 正在重试本轮——${p.code}。`;
    return p.code === undefined
      ? "Mokun 撤回了已完成的回答，并正在重试本轮。"
      : `Mokun 撤回了已完成的回答（${p.code}），并正在重试本轮。`;
  },
  resuming: () => "↻ 正在继续任务…",
  run_interrupted: () =>
    "⚠ 上一次会话被中断（进程崩溃或被强制退出）。上一条回答的部分内容可能缺失。",
  compaction_no_history: () => "暂无可压缩的会话历史。请继续对话，然后再次运行 /compact。",
  compaction_busy: () => "本轮运行期间无法压缩。请停止或等待其完成，然后运行 /compact。",
  compaction_done: (a) =>
    a.compacted === true
      ? "上下文已压缩。较早的轮次已汇总为上下文摘要。最近的轮次已保留；如需早先的确切内容，请重新读取文件。"
      : "没有可压缩的内容——除最近保留的部分外，没有足够的早期上下文。",
  compaction_failed: (a) => withTexts(a, ["error"], ({ error }) => `压缩失败：${error}`),
  context_compacted: (a) => {
    if (a.status === "running") return "正在压缩上下文…";
    if (a.status === "failed") return "上下文压缩失败";
    const n = compactedCount(a);
    return n === undefined ? "上下文已压缩" : `上下文已压缩 · ${n} 条消息`;
  },
  agent_started: (a) =>
    withTexts(a, ["title"], ({ title }) => `已启动自动化“${displayInline(title, 120)}”`),
  session_request_unanswered: (a) => {
    const p = sessionRequestParts(a);
    const how =
      p &&
      (
        {
          completed: "它的运行已结束",
          blocked: "它的运行被阻止",
          failed: "它的运行失败了",
          cancelled: "它的运行已被停止",
          ended: "它的运行已结束"
        } as Record<string, string | undefined>
      )[p.reason];
    if (!p || how === undefined) return undefined;
    const chat = `“${displayInline(p.chat, 120)}”`;
    return `${chat}没有回复你的请求：${how}。`;
  },
  session_request_waiting: (a) => {
    const p = sessionRequestParts(a);
    const what =
      p &&
      ({ permission: "一个权限请求", answer: "一个问题" } as Record<string, string | undefined>)[
        p.reason
      ];
    if (!p || what === undefined) return undefined;
    const chat = `“${displayInline(p.chat, 120)}”`;
    return `${chat}卡在你的请求上：它在等你回答${what}。`;
  },
  agent_script_result: (a) => {
    const p = scriptResultParts(a);
    return p && `脚本已结束（退出码 ${p.exitCode}）\n\n${scriptBlock(p.command, p.output)}`;
  },
  session_restored: (a) => {
    const p = sessionParts(a);
    return p && `会话 ${p.session} 已恢复（${p.messages} 条消息）。`;
  },
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      `⏪ 已恢复检查点——撤销了 ${p.runs} 次运行中的 ${p.filesChanged} 处文件更改` +
      (p.rewound ? "，对话已回退" : "") +
      (p.files !== undefined ? `。⚠️ 未恢复：${p.files}` : "。") +
      (p.shellRan ? " ⚠️ 撤销的运行中还执行了 Shell 命令——它们所做的文件更改未被撤销。" : "")
    );
  },
  command_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `命令 /${command} 已不可用。`),
  mcp_prompt_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `MCP 提示 /${command} 在此处不可用。`),
  mcp_prompt_failed: (a) =>
    withTexts(
      a,
      ["command", "error"],
      ({ command, error }) => `MCP 提示 /${command} 失败：${error}`
    ),
  mcp_callback_port_busy: (a) => {
    const p = portBusyParts(a);
    return (
      p &&
      `MCP 服务器 ${p.server}：端口 ${p.port} 已被占用，登录将改用其他端口。如果服务器只接受一个重定向 URI，请关闭占用端口 ${p.port} 的应用，或修改 callbackPort。`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `连接器 ${p.server} 无法使用已保存的登录信息，因为系统的安全存储不可用。已保存的登录信息会保留；如果一直如此，请在“连接器”页面重新登录。`
        : `连接器 ${p.server} 需要重新登录。Mokun 没有打开浏览器，请在“连接器”页面登录。`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} 已损坏，已移至 ${p.movedTo}（原样保留）。${p.recovered ? "Mokun 已将可读取的内容恢复到新文件中。" : "Mokun 已创建一个新的空文件。"}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} 来自较新的 Mokun（架构 ${p.found}；此版本最高支持 ${p.supported}）。它将以只读方式打开，不会被修改。请更新 Mokun 以完整使用。`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `更新 ${p.database} 失败：${p.error}。${p.backup ? `更新前的副本位于 ${p.backup}。` : "无法创建副本。"}数据未被修改；Mokun 将在下次启动时重试。`
    );
  }
};
