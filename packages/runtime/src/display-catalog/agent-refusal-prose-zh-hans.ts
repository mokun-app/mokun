import type { PhraseTemplate } from "./step-prose-en.js";
import type { AgentRefusalProseKey } from "./agent-refusal-prose-en.js";

/** The handle and rule refusals in the catalog language "zh-Hans". */
export const AGENT_REFUSAL_PROSE_ZH_HANS: Readonly<Record<AgentRefusalProseKey, PhraseTemplate>> = {
  "handle.error.characters": "可使用字母、数字、- 和 _（最多 {max} 个字符，以字母或数字开头）。",
  "handle.error.length": "可使用字母、数字、- 和 _（最多 {max} 个字符，以字母或数字开头）。",
  "handle.error.reserved": "此标识名已保留给内置子智能体。",
  "handle.error.taken": "已有其他自动化使用此标识名。试试 @{name}。",
  "grant.error.not_a_connection": "“{name}”不是此应用的连接",
  "grant.error.tool_not_of": "“{tool}”不是“{server}”的工具",
  "grant.error.tool_not_listed": "“{tool}”目前不在工具列表中",
  "grant.error.folder_needs_path": "文件夹需要一个路径",
  "grant.error.folder_is_home": "请指定个人文件夹内的某个文件夹",
  "grant.error.folder_not_absolute": "请使用绝对路径或以 ~/ 开头的路径。",
  "grant.error.folder_too_broad":
    "该文件夹范围过大：请选择一个子文件夹（不能是个人文件夹、驱动器或卷本身）。",
  "grant.error.folder_system_folder":
    "系统文件夹以及存放凭据或应用数据的文件夹（~/.ssh、~/Library、Mokun 设置）禁止使用。",
  "grant.error.folder_outside_home":
    "文件夹必须位于个人文件夹内或已挂载的卷上（/Volumes、/mnt、/media 或其他驱动器）。",
  "grant.error.folder_hidden_folder": "个人文件夹根目录中以点开头的文件夹（~/.config）不可使用。",
  "grant.error.not_a_website": "“{host}”不是网站地址",
  "grant.error.local_needs_port": "“{host}”是这台电脑：请指明端口，例如 {host}:5173",
  "grant.error.shared_suffix": "“{host}”涵盖其下的所有网站：请指定一个网站",
  "grant.error.not_public_site": "“{host}”不是公开网站",
  "grant.error.command_empty": "命令规则需要一条命令",
  "grant.error.command_not_plain":
    "“{command}”不是一条简单命令：请逐条单独允许命令，不要使用重定向或嵌套 shell",
  "grant.error.command_not_rule": "“{command}”不是命令规则",
  "grant.error.not_a_rule": "“{rule}”不是权限规则",
  "grant.error.too_many_rules": "一个自动化最多包含 {max} 条规则",
  "grant.error.rule_too_long": "规则过长",
  "run.error.attachment_gone": "某个附件已不可用。请重新添加。",
  "run.error.script_attachments": "脚本自动化不接受附件。",
  "run.error.script_dry_run": "脚本自动化无法用模拟运行来预览。",
  "run.error.wrong_runtime": "自动化在 Mokun 的聊天中运行，而不是在代码项目中。",
  "trigger.error.folder_refused": "无法监视文件夹 {folder}。{reason}",
  "trigger.error.folder_unwatchable": "Mokun 无法监视文件夹 {folder}：{detail}",
  "trigger.error.watch_stopped": "Mokun 已停止监视文件夹 {folder}。",
  "trigger.error.pull_request_unreachable": "Mokun 无法读取 GitHub 上的拉取请求：{detail}",
  "trigger.error.pull_request_no_project": "拉取请求触发条件只能在代码项目中使用。"
};
