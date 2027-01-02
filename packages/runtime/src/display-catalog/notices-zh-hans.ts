/** Notice texts in Simplified Chinese (display catalog). */

import { displayInline } from "../utils/skill-hook-display.js";
import {
  checkpointParts,
  compactedCount,
  consentParts,
  discardParts,
  migrationFailedParts,
  newerDatabaseParts,
  portBusyParts,
  pullRequestCareText,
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
  sessionRequestParts,
  countArg
} from "./notice-catalog-types.js";
import { renderStepPhrase } from "./step-phrases.js";

const START_FAILED: StartFailedTitles = {
  stream: "消息未能启动",
  queued_message: "排队消息未能启动",
  session_message: "跨会话消息未能启动",
  side_task: "建议任务未能启动",
  pull_request: "未能开始处理拉取请求",
  brief: "设计需求暂未发送",
  brief_files: "未能附加到设计需求"
};

export const NOTICES_ZH_HANS: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(a, ["hooks"], ({ hooks }) => `钩子未能运行，相应检查未执行\n${hooks}`),
  hook_blocked_prompt: (a) =>
    withTexts(a, ["reason"], ({ reason }) => `项目钩子拦截了该消息：${reason}`) ??
    "项目钩子拦截了该消息。",
  hook_blocked_steer: (a) =>
    withTexts(a, ["reason"], ({ reason }) => `项目钩子拦截了排队的消息：${reason}`) ??
    "项目钩子拦截了排队的消息。",
  hook_message: (a) => withTexts(a, ["message"], ({ message }) => `项目钩子：${message}`),
  hooks_off: (a) => {
    const n = countArg(a, "count");
    if (n === undefined) return undefined;
    return `此项目的 ${n} 个钩子在你允许之前不会运行：项目设置 → 钩子。`;
  },
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "在确认提示展示后，软件包已发生变化"
        : p.reason === "unpinnable"
          ? `Mokun 无法锁定该软件包（${p.detail}）`
          : `Mokun 无法复制该软件包（${p.detail}）`;
    return `技能“${displayInline(p.skill, 120)}”的钩子保持关闭：${displayInline(why, 400)}。未批准任何权限，下次启用该技能时 Mokun 会再次询问。`;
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
        not_serving: "提供商暂无响应"
      }[p.failure];
      return `${lead}。Mokun 将在 ${p.seconds} 秒后重试（第 ${p.attempt}/${p.limit} 次）。`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `提供商要求在下次请求前等待 ${p.seconds} 秒，超出了 Mokun 最长 ${p.maxSeconds} 秒的等待上限。`;
    }
    if (p.variant === "retrying") return `Mokun 正在重试本轮（${p.code}）。`;
    return p.code === undefined
      ? "Mokun 已撤回刚才的回答，正在重试本轮。"
      : `Mokun 已撤回刚才的回答（${p.code}），正在重试本轮。`;
  },
  resuming: () => "↻ 正在继续任务…",
  run_interrupted: () => "⚠ 此回答完成之前 Mokun 已关闭，部分内容可能缺失。",
  run_stopped: () => "已由你停止。此前完成的内容会保留。",
  compaction_no_history: () => "暂无可压缩的会话历史。请继续对话后再运行 /compact。",
  compaction_busy: () => "本轮正在运行，暂无法压缩。请先停止或等待其完成后再运行 /compact。",
  compaction_done: (a) =>
    a.compacted === true
      ? "上下文已压缩：较早的轮次已整理为摘要，最近的轮次已保留。如需查看早先的完整内容，请重新读取相关文件。"
      : "暂无可压缩的内容——除近期保留的部分外，早期上下文还不够多。",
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
          completed: "对方已结束运行",
          blocked: "对方运行受阻",
          failed: "对方运行失败",
          cancelled: "对方已停止运行",
          ended: "对方已结束运行"
        } as Record<string, string | undefined>
      )[p.reason];
    if (!p || how === undefined) return undefined;
    const chat = `“${displayInline(p.chat, 120)}”`;
    return `${chat}未回复你的请求（${how}）。`;
  },
  session_request_waiting: (a) => {
    const p = sessionRequestParts(a);
    const what =
      p &&
      ({ permission: "一项权限请求", answer: "一个问题" } as Record<string, string | undefined>)[
        p.reason
      ];
    if (!p || what === undefined) return undefined;
    const chat = `“${displayInline(p.chat, 120)}”`;
    return `${chat}正在等待你处理${what}，暂无法继续你的请求。`;
  },
  agent_script_result: (a) => {
    const p = scriptResultParts(a);
    return p && `脚本已结束（退出码 ${p.exitCode}）\n\n${scriptBlock(p.command, p.output)}`;
  },
  session_restored: (a) => {
    const p = sessionParts(a);
    return p && `会话 ${p.session} 已恢复（${p.messages} 条消息）。`;
  },
  pull_request_care: (a) =>
    pullRequestCareText(a, {
      ready: (n) => `#${n} 可以合并了。`,
      conflict: (n) => `#${n} 与其基础分支有冲突。请在此写明如何解决。`,
      merged: (n) => `#${n} 已合并，Mokun 不再跟进。`,
      closed: (n) => `#${n} 已关闭，Mokun 不再跟进。`,
      stopped: (n) => `Mokun 不再跟进 #${n}。`,
      stuck: (n, c) => `#${n} 修复后再次失败：${c}。请在此写明如何继续。`
    }),
  chat_forked: (a) =>
    a.fromWorktree === true
      ? "从使用独立工作树的聊天分叉而来。此聊天在项目文件夹中工作。"
      : "从另一个聊天分叉而来。两个聊天处理相同的文件。",
  worktree_merged: (a) =>
    `已将 ${textArg(a, "branch")} 合并到 ${textArg(a, "base")}。此聊天现在在项目文件夹中工作。`,
  worktree_discarded: (a) =>
    "已丢弃工作树。此聊天现在在项目文件夹中工作。" +
    (a.branchKept === true ? `分支 ${textArg(a, "branch")} 仍然保留。` : ""),
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      (p.filesChanged === 0
        ? "⏪ 已恢复检查点：没有需要撤销的文件更改"
        : `⏪ 已恢复检查点：撤销了 ${p.runs} 次运行中的 ${p.filesChanged} 处文件更改`) +
      (p.rewound ? "，并回退了对话" : "") +
      (p.files !== undefined ? `。⚠️ 未能恢复：${p.files}` : "。") +
      (p.shellRan ? " ⚠️ 所撤销的运行中执行过 Shell 命令，它们造成的文件变动未一并撤销。" : "")
    );
  },
  checkpoint_commits_stay: (a) =>
    withTexts(a, ["commits"], ({ commits }) => `此后创建的提交会保留：${commits}。`),
  checkpoint_still_running: (a) =>
    withTexts(
      a,
      ["commands"],
      ({ commands }) => `此后仍在运行：${commands}。重新启动之前，它可能无法与恢复的文件正常配合。`
    ),
  checkpoint_kept: (a) =>
    withTexts(a, ["keptFiles"], ({ keptFiles }) => `已在以下文件中保留你较新的更改：${keptFiles}`),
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
      `MCP 服务器 ${p.server}：端口 ${p.port} 已被占用，登录将改用其他端口。若该服务器仅接受单一重定向 URI，请先关闭占用端口 ${p.port} 的应用，或修改 callbackPort。`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `由于系统安全存储不可用，连接器 ${p.server} 无法读取已保存的登录信息。原有登录信息仍会保留；若问题持续，请前往“连接器”页面重新登录。`
        : `连接器 ${p.server} 需要重新登录。Mokun 未自动打开浏览器，请前往“连接器”页面登录。`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} 已损坏，已原样移至 ${p.movedTo} 保留。${p.recovered ? "Mokun 已将可读取的内容恢复至新文件。" : "Mokun 已新建空文件。"}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} 来自较新版本的 Mokun（架构版本 ${p.found}，当前版本最高支持 ${p.supported}），将以只读方式打开且不做修改。请更新 Mokun 以完整使用。`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `更新 ${p.database} 失败：${p.error}。${p.backup ? `更新前的备份已保存至 ${p.backup}。` : "未能创建备份。"}原有数据未受改动，Mokun 将在下次启动时重试。`
    );
  }
};
