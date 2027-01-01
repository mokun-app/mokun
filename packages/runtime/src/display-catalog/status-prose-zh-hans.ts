/** Status prose in Simplified Chinese (display catalog). */

import { AGENT_REFUSAL_PROSE_ZH_HANS } from "./agent-refusal-prose-zh-hans.js";
import { EXPORT_NOTE_PROSE_ZH_HANS } from "./export-note-prose-zh-hans.js";
import type { StatusProseTable } from "./status-prose-en.js";

export const STATUS_PROSE_ZH_HANS: StatusProseTable = {
  ...AGENT_REFUSAL_PROSE_ZH_HANS,
  ...EXPORT_NOTE_PROSE_ZH_HANS,
  "error.notice": "{title}：{detail}",
  "error.stopped_by_user": "用户已停止",
  "error.title.out_of_credits": "额度已用完",
  "error.title.rate_limited": "请求过于频繁",
  "error.title.provider_unavailable": "提供商不可用",
  "error.title.provider_rejected": "提供商拒绝了请求",
  "error.title.circuit_open": "已暂停连接提供商",
  "error.title.invalid_layout": "Mokun 拦截了无效请求",
  "error.title.model_output_rejected": "回答未获接受",
  "error.title.cancelled": "请求已取消",
  "error.title.malformed_sse": "收到的回答数据已损坏",
  "error.title.stream_stalled": "回答传输中断",
  "error.title.provider_crashed": "模型意外停止",
  "error.title.model_unloaded": "模型未加载",
  "error.title.context_window_too_small": "模型上下文过小",
  "error.title.deployment_not_found": "未找到 Azure 部署",
  "error.title.local_model_failed": "模型无法启动",
  "error.title.model_not_found": "模型不可用",
  "error.title.chatgpt_signin": "需要登录 ChatGPT",
  "error.title.chatgpt_usage_limit": "已达到 ChatGPT 使用上限",
  "error.title.provider_unselected": "尚未配置模型",
  "error.title.provider_not_set_up": "提供商尚未设置",
  "error.title.timeout": "回答响应超时",
  "error.title.auth_failed": "提供商身份验证失败",
  "error.title.unreachable": "无法连接提供商",
  "error.title.response_failed": "回复失败",
  "error.title.request_failed": "请求失败",
  "error.title.request_preparation": "无法构建请求",
  "error.detail.out_of_credits": "所选提供商的 token 额度已用完。请为账户充值后继续。",
  "error.detail.rate_limited": "提供商暂时限制了请求频率。请稍候片刻再继续。",
  "error.detail.server_error": "提供商服务器发生错误。请稍后重试。",
  "error.detail.http_rejected": "提供商拒绝了该请求（HTTP {status}）。{reason}",
  "error.detail.rejected_before_start": "提供商在开始生成前拒绝了此请求。",
  "error.detail.circuit_open": "提供商连续多次失败，Mokun 已暂时停止向其发送请求。",
  "error.detail.invalid_layout": "该请求不符合提供商协议规范，Mokun 已在发送前将其拦截。",
  "error.detail.model_output_rejected": "提供商判定模型输出无效：{reason} 继续即可重试。",
  "error.detail.no_detail": "未提供详细信息。",
  "error.detail.cancelled": "发往提供商的请求在完成前已取消。",
  "error.detail.malformed_sse": "提供商返回了 Mokun 无法解析的数据。继续即可重试。",
  "error.detail.stream_stalled": "提供商在返回回答中途中断了传输。继续即可重试。",
  "error.detail.provider_crashed": "请求期间，运行模型的本地服务意外停止。请重启该服务后再继续。",
  "error.detail.model_unloaded": "请先在提供商中加载所选模型，然后重试。",
  "error.detail.context_window_too_small":
    "当前模型加载的上下文长度为 {window} 个 token，而 Mokun 对话至少需要 {needed} 个。请以更大的上下文重新加载（LM Studio：Context Length），或切换其他模型。",
  "error.detail.deployment_not_found":
    "请使用 Azure 部署名称作为模型 ID（提供商 → Azure → 部署），而非目录中的模型名称。",
  "error.detail.model_not_found":
    "提供商未提供所选模型，该模型可能已更名或下线。请在模型选择器中改选其他模型后重新发送。",
  "error.detail.chatgpt_signin":
    "请打开“提供商”，选择 ChatGPT 并选择“Continue with ChatGPT”，然后重新发送。",
  "error.detail.chatgpt_usage_limit":
    "请在 ChatGPT 设置的“用量”（chatgpt.com/settings/usage）中查看你的订阅上限或为 Mokun 设置的额度，然后重新发送。",
  "chatgpt.signin.signed_out":
    "尚未登录 ChatGPT。请打开“提供商”，选择 ChatGPT 并选择“Continue with ChatGPT”。",
  "chatgpt.signin.needs_reauth": "ChatGPT 登录已过期。请打开“提供商”，选择 ChatGPT 并重新登录。",
  "chatgpt.signin.plan_usage_disabled":
    "本次登录未授权使用 ChatGPT 订阅额度。请打开“提供商”，选择 ChatGPT 并重新登录以开启授权。",
  "chatgpt.signin.client": "OpenAI 拒绝了 Mokun 的 ChatGPT 客户端注册。请先退出登录，再重新登录。",
  "chatgpt.signin.unavailable": "无法连接 OpenAI 登录服务，未能续期 ChatGPT 会话。请稍后重试。",
  "chatgpt.signin.declined": "登录请求已在浏览器中取消或拒绝。",
  "chatgpt.signin.not_finished": "登录未完成（{reason}）。",
  "chatgpt.signin.timed_out": "登录超时",
  "chatgpt.signin.cancelled": "登录已取消",
  "chatgpt.signin.no_client": "OpenAI 未为此次注册签发客户端。",
  "chatgpt.signin.other_registration": "OpenAI 返回了另一项注册的响应。请重新登录。",
  "chatgpt.signin.no_id_token": "OpenAI 未返回 ID 令牌。",
  "chatgpt.signin.other_account": "当前登录的是另一个 ChatGPT 账户。如需切换，请先退出登录。",
  "chatgpt.signin.exchange_refused":
    "登录遭拒（{detail}）。OpenAI 未签发令牌，可能是该账户的订阅方案或团队工作区不允许在其他应用中使用 ChatGPT 额度。",
  "chatgpt.signin.failed": "登录失败：{detail}",
  "discard.steering_echo": "助手复述了 Mokun 的引导文本，将去除复述内容后重试。",
  "discard.empty_response": "模型返回了空回答，Mokun 正在重试。",
  "discard.repetition_stopped": "输出反复重复相同内容，Mokun 已停止。请精简指令或更换模型。",
  "discard.repetition_retry": "Mokun 已中止重复的回答，正在重试本轮。",
  "discard.write_path": "Mokun 在输出中途拦截了不允许的写入路径，正在调整方案。",
  "discard.fabricated_result": "Mokun 已停止本轮：模型自行伪造了工具返回结果。",
  "discard.malformed_retry": (a) =>
    a.tools === undefined
      ? "工具调用不完整或格式有误。正在重试。"
      : `工具调用不完整或格式有误（${a.tools}）。正在重试。`,
  "discard.malformed_inband": (a) =>
    a.tools === undefined
      ? "工具调用不完整或格式有误。正在改用内联工具语法重试。"
      : `工具调用不完整或格式有误（${a.tools}）。正在改用内联工具语法重试。`,
  "discard.malformed_structured": (a) =>
    a.tools === undefined
      ? "工具调用不完整或格式有误。正在改用结构化工具输出重试。"
      : `工具调用不完整或格式有误（${a.tools}）。正在改用结构化工具输出重试。`,
  "discard.cut_call": "{tool} 调用尚未完成即中断，未予执行。正在重试。",
  "discard.write_limit_artifact": "文件写入达到 token 上限，正在改用文件工具重试。",
  "discard.write_limit_data": "文件写入达到 token 上限，正在改用结构化数据方式重试。",
  "discard.write_limit_replace": "文件写入达到 token 上限，正在改用先读后换的方式重试。",
  "discard.write_limit_chunked": "文件写入达到 token 上限，正在使用 {tools} 分块重试。",
  "discard.stopped_mid_stream": "回答在中途中断，正在调整方式重试。",
  "discard.rejected_output": (a) =>
    `${a.tools === undefined ? "提供商判定模型输出无效并已拒绝。" : `提供商判定工具调用（${a.tools}）无效并已拒绝。`}${a.inband === undefined ? "正在重试。" : "正在改用内联工具语法重试。"}`,
  "error.detail.provider_unselected": "添加一个模型即可开始对话。",
  "error.detail.provider_not_set_up": "此提供商还没有基础 URL。",
  "error.detail.timeout": "提供商响应超时。继续即可重试。",
  "error.detail.auth_failed":
    "Mokun 无法登录提供商。请在“设置 › 提供商”中检查你的 API 密钥或连接设置。",
  "error.detail.provider_keys_pending":
    "Mokun 尚未从钥匙串获取到提供商密钥。请允许 Mokun 访问钥匙串后再重新发送。",
  "error.detail.unreachable": "Mokun 无法连接所选提供商。请检查网络连接，或确认本地服务已启动。",
  "error.detail.local_model_out_of_memory":
    "所需内存超过了这台电脑的可用内存。请缩短对话长度、选择更小的模型版本，或关闭其他应用后再继续。",
  "error.detail.local_model_unsupported": "Mokun 自带的引擎暂时无法运行此类模型。请选择其他模型。",
  "error.detail.local_model_damaged": "模型文件已损坏。请删除该模型并重新下载。",
  "error.detail.local_model_missing": "未找到模型文件。请连接文件所在的磁盘，或重新下载。",
  "error.detail.local_model_refused_options":
    "引擎无法以该模型的当前设置启动。请重置该模型的“专家设置”，或改回 Mokun 自带的引擎，然后再继续。",
  "error.detail.local_model_not_started": "引擎未能启动。继续即可重试。",
  "error.detail.unreachable_local":
    "{host} 上无服务监听，本地模型服务器尚未启动。请先启动服务后再继续。",
  "error.detail.unreachable_host":
    "Mokun 无法连接 {host}。请检查网络连接及提供商服务状态后再继续。",
  "error.detail.request_failed": "向提供商发送请求失败。继续即可重试。",
  "error.detail.request_preparation": "Mokun 无法构建请求：{reason}",
  "progress.filming_frame": "正在录制第 {index}/{count} 帧",
  "progress.encoding_gif_frame": "正在编码 GIF 第 {index}/{count} 帧",
  "progress.encoding_video_frame": "正在编码视频第 {index}/{count} 帧",
  "progress.encoding_mp4": "正在编码 MP4",
  "progress.check.typecheck": "正在检查类型",
  "progress.check.eslint": "正在检查代码规范",
  "progress.check.python_lint": "正在检查 Python 代码",
  "progress.check.node_syntax": "正在检查脚本语法",
  "progress.check.audit": "正在审计依赖",
  "progress.check.test": "正在运行测试",
  "progress.running_named": "正在运行 {check}",
  "progress.running_check": "正在运行 {check} 检查",
  "progress.scanning_code_quality": "正在扫描代码质量",
  "progress.checking_project_runs": "正在验证项目能否正常运行",
  "progress.checking_script_integration": "正在检查脚本集成",
  "progress.starting_browser": "正在启动浏览器",
  "progress.loading_model_little_memory":
    "正在加载模型。可用内存较少，因此较慢；关闭其他应用可加快速度。",
  "progress.loading_page": "正在加载 {page}",
  "progress.running_checks_on": (a) => `正在 ${a.page} 上运行 ${a.count} 项检查`,
  "progress.taking_screenshot": "正在截图",
  "progress.reading_scanned_pages": "正在读取扫描页 {range}/{total}（OCR）· {file}",
  "progress.transcribing": "正在转写 {file}",
  "progress.converting_for_transcription": "正在转换 {file} 以便转写",
  "progress.transcribing_percent": "正在转写 {file} · {percent}%",
  "progress.summarizing": "正在总结 {host}",
  "progress.read_pages": "已读取 {done}/{total} 个页面 · {host}",
  "progress.rendering_in_browser": "正在浏览器中渲染 {host}",
  "progress.loading_host": "正在加载 {host}",
  "progress.collecting_page": "正在收集第 {index}/{count} 个页面 · {host}",
  "progress.crawling_page": "正在抓取第 {index} 页（最多 {max} 页）· 深度 {depth} · {host}",
  "progress.planning_queries": "正在规划搜索查询",
  "progress.round_searching": (a) =>
    `第 ${a.round} 轮 · 正在搜索“${a.query}”${Number(a.more) > 0 ? `（另有 ${a.more} 项）` : ""}`,
  "progress.round_reading": (a) => `第 ${a.round} 轮 · 正在读取 ${a.count} 个页面（${a.hosts}）`,
  "progress.round_coverage": (a) => `第 ${a.round} 轮 · 正在检查覆盖情况（已读 ${a.count} 个来源）`,
  "progress.round_reframing": "第 {round} 轮 · 正在调整研究角度：“{reframe}”",
  "progress.cross_checking": "正在交叉核验 {count} 个来源的说法",
  "resume.already_running": "正在生成中。",
  "resume.nothing_to_continue": "没有可继续的中断任务。",
  "resume.load_model": "请先加载所选模型，再继续。",
  "resume.pick_model": "请先在模型选择器中换选其他模型，再继续。",
  "resume.pick_provider": "请先在“设置”中选择提供商，再继续。",
  "resume.fix_azure": "请先修正 Azure 部署名称，再继续。",
  "resume.invalid_request": "提供商判定请求无效并已拒绝。",
  "resume.fix_request": "请先修正提供商或模型请求配置，再继续。",
  "advisory.inline": "{title}——{detail}",
  "advisory.kv_title": "KV 缓存复用率仅 {percent}%——每轮都在重新预填充历史",
  "advisory.kv_detail":
    "在 llama-server 上，这通常是由于开启了多个槽位：KV 缓存按 `--parallel N` 拆分，导致连续轮次落入不同槽位。建议用 `--parallel 1` 专注服务单个对话。若模型文件位于网络或外置存储上，还需加上 `--no-mmap`——通过网络分页加载权重会拖慢预填充速度。",
  "advisory.envelope_title":
    "模型上下文小于 Mokun 当前设置：超出服务端 {window} 上限 {over} 个 token（{prompt} + {completion}）",
  "advisory.envelope_detail":
    "请新建聊天、换用上下文更大的模型，或在“设置 › 高级 › 上下文”中调低“上下文大小”。否则每轮工具调用请求的容量都会超出服务端上限，导致上下文滑动或请求失败，KV 缓存也会随之失效。",
  "advisory.overshoot_title":
    "模型上下文小于 Mokun 当前设置：预计需要 {prompt} 个 token，服务端仅提供 {window}",
  "advisory.overshoot_detail_lmstudio":
    "请在 LM Studio 的模型加载设置中调大上下文长度，或在“设置 › 高级 › 上下文”中调低“上下文大小”以匹配。也可以换用上下文更大的模型。",
  "advisory.overshoot_detail_server":
    "请换用上下文更大的模型、在“设置 › 高级 › 上下文”中将“上下文大小”调低至服务端实际值，或调大服务器上下文（llama-server `--ctx-size`）。",
  "advisory.underuse_title": "服务端提供 {window} 个上下文 token，当前仅使用了 {prompt} 个",
  "advisory.underuse_detail":
    "调大“设置 › 高级 › 上下文”中的“上下文大小”，可让对话在触发压缩前持续更久。压缩会损失部分细节，未充分利用的窗口相当于浪费了可用空间。",
  "advisory.spec_title": "{model} 支持推测解码，当前未开启",
  "advisory.identity_title": "服务器返回的模型中未包含所请求的 {model}",
  "advisory.identity_detail":
    "当前唯一活跃的 {source} 模型为 {observed}。Mokun 不会将这些 ID 视为别名。在依赖目录特定行为前，请选择服务器实际报告的模型 ID，或添加明确的模型引用。",
  "advisory.degraded_title": "{model} 在此端点正以降级模式运行",
  "advisory.degraded_detail":
    "{reasons}。Mokun 仍可继续工作，但强制工具调用或推理能力可能减弱。请检查提供商或路由设置，或改用支持该特性的路由。",
  "harness.rolled_back": "Harness 已回滚更改（{subject}）：{cause}",
  "harness.demoted_block": "Harness 已降级一项无法验证的拦截（{guard}）",
  "error.detail.model_not_in_list":
    "“{model}”不在 {provider} 当前的模型列表中。请在模型选择器中改选其他模型后重新发送。",
  "send.refused.running_elsewhere":
    "此聊天正在另一个 Mokun 进程中运行。请等待该回答完成后重新发送。",
  "plan.refused.decision": "请选择“批准”或“要求修改”。",
  "plan.refused.not_plan_mode": "当前聊天已退出计划模式。",
  "plan.refused.generating": "请等待当前回答完成。",
  "plan.refused.no_plan": "当前没有等待批准的计划。",
  "plan.refused.stale": "已有更新的计划取代了此计划。",
  "plan.refused.feedback_required": "请先说明你希望修改的内容。",
  "plan.refused.not_sent": "无法提交对计划的回复，请重试。",
  "plan.refused.answered": "此计划已有回复。",
  "plan.refused.no_steps": "请至少保留计划中的一个步骤。",
  "import.error.unreadable": "无法读取所选文件。",
  "import.error.unrecognized": "Mokun 无法识别此导出文件。",
  "import.error.download_list":
    "此文件不含聊天记录，仅包含 Claude 的下载链接。请在已登录 Claude 的浏览器中打开其中的链接，再回到此处选择下载好的 ZIP 文件。链接 24 小时内有效。",
  "design.error.project_not_found": "找不到该设计。",
  "design.error.no_pages": "该设计尚无页面。",
  "design.error.invalid_params": "请求不完整。",
  "design.error.unknown_design_system": "该设计系统已不存在。",
  "design.error.unavailable": "当前暂不可用。",
  "design.error.choose_code_folder": "请选择一个代码文件夹。",
  "design.error.code_folder_missing": "所选的代码文件夹不存在。",
  "design.error.code_folder_not_a_folder": "所选路径不是文件夹。",
  "design.error.code_folder_reserved":
    "此文件夹存放了 Mokun 自身的数据，请选择你自己的代码文件夹。",
  "design.error.render_failed": "无法生成预览。",
  "design.error.stale": "你打开此页面后，页面内容已发生变化。请重新加载后再试。",
  "design.error.page_not_found": "找不到此页面。",
  "design.error.presentation_not_opened": "无法在“设计”中打开该演示文稿：{detail}",
  "design.error.page_busy": "请等待助手处理完此页面后再试。",
  "design.error.nothing_to_undo": "此页面暂无可撤销的更改。",
  "design.error.nothing_to_redo": "此页面暂无可重做的更改。",
  "design.error.version_unavailable": "该版本已不可用。",
  "design.error.not_a_copy": "此页面不是其他页面的副本。",
  "design.error.source_gone": "此页面的源页面已不存在。",
  "design.error.save_failed": "无法保存此更改。",
  "design.error.duplicate_failed": "无法创建此设计的副本。",
  "design.error.name_required": "请输入名称。",
  "design.error.edit_no_text": "请选择包含可编辑文字的元素。",
  "design.error.edit_not_styleable": "此处无法设置该元素的样式。",
  "design.error.edit_property_refused": "编辑模式不支持修改“{property}”。",
  "design.error.edit_value_refused": "编辑模式不支持写入“{value}”。",
  "design.error.edit_not_a_token": "“{name}”不是有效的设计令牌。",
  "design.error.edit_tweak_unknown": "“{id}”不是此页面的微调项。",
  "design.error.edit_tweak_value": "该值不适用于微调项“{id}”。",
  "design.error.edit_text_split": "此文字由页面动态生成或跨标签拆分，请让 Mokun 来修改。",
  "design.error.edit_text_changed": "选中后此文字已发生变化，请重新选择该元素。",
  "design.error.edit_text_ambiguous":
    "此文字在页面中出现了 {count} 次，请告诉 Mokun 需要修改哪一处。",
  "design.error.system_folder_required": "请将设计系统放在 artifacts/ 下的独立文件夹中。",
  "design.error.add_system_failed": "无法添加此设计系统。",
  "design.error.import_failed": "无法导入此设计系统：{detail}",
  "design.error.import_source_missing": "所选项目已不存在。",
  "design.error.import_unsupported":
    "请选择文件夹、.zip 压缩包、Markdown 文件、Figma .fig 文件或 PowerPoint 模板（.pptx、.potx）。",
  "design.error.import_too_many_files": "此文件夹包含的文件超过 {count} 个。",
  "design.error.folder_too_large": "此文件夹超出大小限制。",
  "design.error.archive_too_large": "此压缩包超出大小限制。",
  "design.error.file_too_large": "{file} 超出大小限制。",
  "design.error.import_no_system":
    "未找到设计系统：需要 design-system.json、tokens.json、DESIGN.md 或 README.md。",
  "design.error.import_empty": "{file} 为空。",
  "design.error.github_url_invalid":
    "请使用 GitHub 仓库地址：https://github.com/<owner>/<repo>[/tree/<branch>/<folder>]。",
  "design.error.repo_too_large": "此仓库超出大小限制。",
  "design.error.fetch_failed": "无法获取此仓库：{detail}",
  "design.error.url_invalid": "请使用网站地址：https://example.com/",
  "design.error.url_refused": "无法从此处打开该地址：它不是公开可访问的网站。",
  "design.error.capture_failed": "无法抓取此网站：{detail}",
  "design.error.compare_host_unconfirmed": "请确认允许 Mokun 打开 {host}。",
  "design.error.compare_failed": "无法与运行中的应用对比：{detail}",
  "design.error.choose_file": "请选择一个文件。",
  "design.error.too_many_brief_files": "单条消息最多附加 {count} 个文件。",
  "design.error.attach_failed": "无法附加此文件：{detail}",
  "design.error.edit_alike_too_many": "此页面的同类元素超过 {count} 个——请让 Mokun 来修改。",
  "design.error.edit_target_missing":
    "此元素不在页面源码中（由脚本生成或位于嵌入内容内），请让 Mokun 来修改。",
  "design.error.edit_not_an_image": "请选择要更改的图片。",
  "design.error.edit_image_refused":
    "该文件不是网页支持的图片格式（仅支持 PNG、JPEG、WebP、GIF 或 AVIF）。",
  "design.error.deck_not_found": "此页面不包含幻灯片，因此没有可编辑的备注。",
  "design.error.deck_slide_not_found": "该幻灯片已不在页面中，请重新加载后重试。",
  "design.error.deck_last_slide": "演示文稿至少要保留一张幻灯片。",
  "design.error.edit_reorder_unplaceable":
    "在不破坏页面布局的前提下，无法将该元素移至所选元素旁，请让 Mokun 来调整。",
  "design.error.edit_align_unplaceable":
    "此处无法对齐所选内容（需要方向匹配的 flex 或 grid 父容器），请让 Mokun 来对齐。",
  "design.error.comment_no_anchor": "该评论没有可锚定的元素。",
  "design.error.comments_full": "此页面已达 {count} 条评论上限，请先解决或删除部分评论。",
  "design.error.handoff_failed": "无法写入应用所需的文件：{detail}",
  "design.error.request_failed": "无法准备该请求：{detail}",
  "design.error.send_failed": "无法发送该请求。",
  "design.error.nothing_to_send": "暂无可发送的评论。",
  "design.warning.layout_pictures_partial": "共 {total} 个版式，仅 {count} 个成功渲染为图片。",
  "design.warning.layout_pictures_failed": "版式缺少预览图：无法渲染（{detail}）。",
  "design.warning.icons_unsafe":
    "{count} 张小型 SVG 图片未收录到图标集：文件包含脚本、外部引用、样式或元素，无法安全用于网页。",
  "design.warning.components_capped": "共展示 {total} 张幻灯片，仅前 {count} 张已转为组件。",
  "design.warning.slide_not_converted": "第 {slide} 张幻灯片未生成组件：无法转换（{detail}）。",
  "design.warning.component_pictures_failed": "组件 {range} 缺少预览图：无法渲染（{detail}）。",
  "design.warning.component_pictures_partial": "共 {total} 个组件，其中 {count} 个未能渲染为图片。",
  "design.warning.code_components_capped": "代码中共找到 {total} 个组件，仅导入了前 {count} 个。",
  "design.warning.code_components_described":
    "共 {total} 个组件，其中 {count} 个未能渲染，仅根据源码生成说明：{detail}。",
  "design.warning.code_components_dropped":
    "共 {total} 个组件，其中 {count} 个已略过：既无法渲染，也缺少可描述的标记（{detail}）。",
  "design.warning.code_components_tailwind_config":
    "未能完整读取 Tailwind 主题（已跳过部分配置、插件或 v3 样式表），自定义颜色或工具类可能缺失。",
  "design.warning.code_components_tailwind_failed":
    "无法编译 Tailwind 样式，组件将仅保留自身的 CSS：{detail}。",
  "design.warning.native_components_no_picture":
    "共 {total} 个 SwiftUI 组件，其中 {count} 个已有网页复刻，但缺少原生组件的参考图：{detail}。",
  "design.warning.vector_pictures":
    "EMF/WMF 矢量图片将作为资源保留，但无法在 HTML 页面中直接显示。",
  "design.warning.font_embedding_restricted":
    "该包内嵌了 {family}，但该字体许可不允许从文档安装，因此未导出其字体文件。",
  "design.warning.font_embedding_unsupported":
    "该包内嵌了 {family}，但其字体数据经过压缩或采用 Mokun 无法读取的格式，因此未导出其字体文件。",
  "design.warning.figma_no_colors":
    "该 Figma 文件未定义颜色样式或变量，已根据各图层的实际用法提取配色。",
  "design.warning.figma_fonts_missing":
    ".fig 文件不包含字体数据，请添加 {families} 的字体文件以便加载。",
  "design.warning.icon_sheet_failed": "部分图标未能显示在图标总览图中：无法渲染（{detail}）。"
};
