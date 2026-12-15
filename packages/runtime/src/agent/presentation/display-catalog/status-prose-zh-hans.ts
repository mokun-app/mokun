/** Status prose in Simplified Chinese (display catalog). */

import type { StatusProseTable } from "./status-prose-en.js";

export const STATUS_PROSE_ZH_HANS: StatusProseTable = {
  "error.notice": "{title}：{detail}",
  "error.stopped_by_user": "已由用户停止",
  "error.title.out_of_credits": "额度已用完",
  "error.title.rate_limited": "请求过于频繁",
  "error.title.provider_unavailable": "提供商不可用",
  "error.title.provider_rejected": "提供商拒绝了请求",
  "error.title.circuit_open": "提供商已暂时暂停",
  "error.title.invalid_layout": "Mokun 拦下了一个无效请求",
  "error.title.model_output_rejected": "回答被拒绝",
  "error.title.cancelled": "请求已取消",
  "error.title.malformed_sse": "回答到达时已损坏",
  "error.title.stream_stalled": "回答不再到达",
  "error.title.provider_crashed": "模型意外停止",
  "error.title.model_unloaded": "模型未加载",
  "error.title.context_window_too_small": "模型上下文过小",
  "error.title.deployment_not_found": "未找到 Azure 部署",
  "error.title.model_not_found": "模型不可用",
  "error.title.chatgpt_signin": "需要登录 ChatGPT",
  "error.title.chatgpt_usage_limit": "已达到 ChatGPT 使用上限",
  "error.title.provider_unselected": "还没有设置模型",
  "error.title.timeout": "回答耗时过长",
  "error.title.auth_failed": "提供商身份验证失败",
  "error.title.unreachable": "无法连接提供商",
  "error.title.request_failed": "请求失败",
  "error.title.request_preparation": "无法准备请求",
  "error.detail.out_of_credits": "所选提供商已没有剩余的 token 额度。请为账户充值后继续。",
  "error.detail.rate_limited": "提供商正在临时限制请求。请稍等片刻后继续。",
  "error.detail.server_error": "提供商出现服务器错误。请稍后重试。",
  "error.detail.http_rejected": "提供商拒绝了该请求（HTTP {status}）。{reason}",
  "error.detail.rejected_before_start": "提供商在生成开始前拒绝了此请求。",
  "error.detail.circuit_open": "提供商多次失败，Mokun 已暂时暂停请求。",
  "error.detail.invalid_layout": "Mokun 在发送违反提供商约定的请求前已停止。",
  "error.detail.model_output_rejected": "提供商以无效为由拒绝了模型输出：{reason} 继续即可重试。",
  "error.detail.no_detail": "未提供详细信息。",
  "error.detail.cancelled": "提供商请求在完成前被取消。",
  "error.detail.malformed_sse": "提供商发来了 Mokun 无法读取的数据。继续即可重试。",
  "error.detail.stream_stalled": "提供商在回答中途停止了发送。继续即可重试。",
  "error.detail.provider_crashed": "请求期间，提供模型的程序停止了。请重新启动它，然后继续。",
  "error.detail.model_unloaded": "请在提供商中加载所选模型，然后重试。",
  "error.detail.context_window_too_small":
    "此模型加载时的上下文为 {window} 个 token；Mokun 进行聊天至少需要 {needed} 个。请使用更大的上下文重新加载（LM Studio：Context Length），或选择其他模型。",
  "error.detail.deployment_not_found":
    "请将 Azure 部署名称用作模型 ID（提供商 → Azure → 部署），而不是目录中的模型名称。",
  "error.detail.model_not_found":
    "提供商不提供所选模型——它可能已被重命名或下线。请在模型选择器中选择其他模型后重新发送。",
  "error.detail.chatgpt_signin":
    "打开“提供商”，选择 ChatGPT 并点击“Continue with ChatGPT”，然后重新发送。",
  "error.detail.chatgpt_usage_limit":
    "请在 ChatGPT 设置的“用量”（chatgpt.com/settings/usage）中查看 ChatGPT 订阅或为 Mokun 设置的上限，然后重新发送。",
  "chatgpt.signin.signed_out":
    "尚未登录 ChatGPT。打开“提供商”，选择 ChatGPT 并点击“Continue with ChatGPT”。",
  "chatgpt.signin.needs_reauth": "ChatGPT 登录已过期。打开“提供商”，选择 ChatGPT 并重新登录。",
  "chatgpt.signin.plan_usage_disabled":
    "此次登录未启用 ChatGPT 订阅用量。打开“提供商”，选择 ChatGPT 并重新登录以允许使用。",
  "chatgpt.signin.client": "OpenAI 拒绝了 Mokun 的 ChatGPT 注册。请退出登录后重新登录。",
  "chatgpt.signin.unavailable":
    "无法连接 OpenAI 的登录服务，因此未能续期 ChatGPT 会话。请稍后重试。",
  "chatgpt.signin.declined": "登录在浏览器中被拒绝。",
  "chatgpt.signin.not_finished": "登录未完成（{reason}）。",
  "chatgpt.signin.timed_out": "登录超时",
  "chatgpt.signin.cancelled": "登录已取消",
  "chatgpt.signin.no_client": "OpenAI 没有为此注册签发客户端。",
  "chatgpt.signin.other_registration": "OpenAI 针对另一个注册作出了响应。请重新登录。",
  "chatgpt.signin.no_id_token": "OpenAI 没有返回 ID 令牌。",
  "chatgpt.signin.other_account": "这是另一个 ChatGPT 账户。请先退出登录，再切换账户。",
  "chatgpt.signin.exchange_refused":
    "登录被拒绝（{detail}）。OpenAI 没有为此次登录签发令牌；这可能是因为该账户的订阅或工作区不允许在其他应用中使用 ChatGPT。",
  "chatgpt.signin.failed": "登录失败：{detail}",
  "discard.steering_echo": "助手重复了 Mokun 的控制文本。将不带重复内容重试。",
  "discard.empty_response": "模型返回了空回答。Mokun 正在重试。",
  "discard.repetition_stopped": "输出反复相同，Mokun 已停止。请缩短指令或换一个模型。",
  "discard.repetition_retry": "Mokun 已停止重复的回答，正在重试本轮。",
  "discard.write_path": "Mokun 在回答中途拦下了不允许的写入路径，正在改道。",
  "discard.fabricated_result": "Mokun 已停止本轮：模型开始自行编写工具结果。",
  "discard.malformed_retry": (a) =>
    a.tools === undefined
      ? "工具调用不完整或格式有误。正在重试。"
      : `工具调用不完整或格式有误（${a.tools}）。正在重试。`,
  "discard.malformed_inband": (a) =>
    a.tools === undefined
      ? "工具调用不完整或格式有误。正在用文本内的工具语法重试。"
      : `工具调用不完整或格式有误（${a.tools}）。正在用文本内的工具语法重试。`,
  "discard.malformed_structured": (a) =>
    a.tools === undefined
      ? "工具调用不完整或格式有误。正在用结构化的工具输出重试。"
      : `工具调用不完整或格式有误（${a.tools}）。正在用结构化的工具输出重试。`,
  "discard.cut_call": "对 {tool} 的调用在完成前被截断，未执行。正在重试。",
  "discard.write_limit_artifact": "文件写入达到 token 上限：正在通过文件工具重试。",
  "discard.write_limit_data": "文件写入达到 token 上限：正在通过结构化数据路径重试。",
  "discard.write_limit_replace": "文件写入达到 token 上限：正在先读取再替换现有路径，然后重试。",
  "discard.write_limit_chunked": "文件写入达到 token 上限：正在用 {tools} 分块重试。",
  "discard.stopped_mid_stream": "回答中途停止：正在换用修正后的方式重试。",
  "discard.rejected_output": (a) =>
    `${a.tools === undefined ? "提供商拒绝了无效的模型输出。" : `提供商将工具调用（${a.tools}）拒绝为无效的模型输出。`}${a.inband === undefined ? "正在重试。" : "正在用文本内的工具语法重试。"}`,
  "error.detail.provider_unselected": "添加一个模型即可获得回答。",
  "error.detail.timeout": "提供商响应时间过长。继续即可重试。",
  "error.detail.auth_failed":
    "Mokun 无法登录提供商。请在“设置 › 提供商”中检查你的 API 密钥或连接。",
  "error.detail.provider_keys_pending":
    "Mokun 尚未从钥匙串获得提供商密钥。请允许 Mokun 使用钥匙串，然后重新发送。",
  "error.detail.unreachable":
    "Mokun 无法连接所选提供商。请检查你的网络连接，或本地服务器是否在运行。",
  "error.detail.unreachable_local":
    "{host} 上没有程序在监听，本地模型服务器未运行。请先启动它，然后继续。",
  "error.detail.unreachable_host":
    "Mokun 无法连接 {host}。请检查网络连接以及提供商是否可用，然后继续。",
  "error.detail.request_failed": "向提供商发送的请求失败。继续即可重试。",
  "error.detail.request_preparation": "Mokun 无法构建请求：{reason}",
  "progress.filming_frame": "正在录制第 {index}/{count} 帧",
  "progress.encoding_gif_frame": "正在编码 GIF 第 {index}/{count} 帧",
  "progress.encoding_video_frame": "正在编码视频第 {index}/{count} 帧",
  "progress.encoding_mp4": "正在编码 MP4",
  "progress.check.typecheck": "正在检查类型",
  "progress.check.eslint": "正在检查代码风格",
  "progress.check.python_lint": "正在检查 Python 代码",
  "progress.check.node_syntax": "正在检查脚本语法",
  "progress.check.audit": "正在审计依赖",
  "progress.check.test": "正在运行测试",
  "progress.running_named": "正在运行 {check}",
  "progress.running_check": "正在运行 {check} 检查",
  "progress.scanning_code_quality": "正在扫描代码质量",
  "progress.checking_project_runs": "正在检查项目能否运行",
  "progress.checking_script_integration": "正在检查脚本集成",
  "progress.starting_browser": "正在启动浏览器",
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
    `第 ${a.round} 轮 · 正在搜索“${a.query}”${Number(a.more) > 0 ? ` 另有 ${a.more} 项` : ""}`,
  "progress.round_reading": (a) => `第 ${a.round} 轮 · 正在读取 ${a.count} 个页面（${a.hosts}）`,
  "progress.round_coverage": (a) => `第 ${a.round} 轮 · 正在检查覆盖情况（已读 ${a.count} 个来源）`,
  "progress.round_reframing": "第 {round} 轮 · 正在重新界定主题：“{reframe}”",
  "progress.cross_checking": "正在交叉核对 {count} 个来源中的说法",
  "resume.already_running": "生成已在进行中。",
  "resume.nothing_to_continue": "没有可继续的中断生成。",
  "resume.load_model": "继续之前请先加载所选模型。",
  "resume.pick_model": "继续之前请在模型选择器中选择其他模型。",
  "resume.pick_provider": "继续之前请在设置中选择提供商。",
  "resume.fix_azure": "继续之前请修正 Azure 部署名称。",
  "resume.invalid_request": "提供商以无效为由拒绝了请求。",
  "resume.fix_request": "继续之前请修正对提供商/模型的请求。",
  "advisory.inline": "{title}——{detail}",
  "advisory.kv_title": "KV 缓存复用率仅为 {percent}%——每一轮都在重新预填充历史",
  "advisory.kv_detail":
    "在 llama-server 上，这通常是因为有多个槽位：KV 缓存按 `--parallel N` 分割，连续的轮次落在不同槽位。请用 `--parallel 1` 只服务一个聊天。如果模型文件位于网络或外部卷上，还需添加 `--no-mmap`——通过网络分页加载权重会拖慢预填充。",
  "advisory.envelope_title":
    "模型的上下文对 Mokun 的设置来说太小：比服务端的 {window} 多出 {over} 个 token（{prompt} + {completion}）",
  "advisory.envelope_detail":
    "请开始新的聊天、选择上下文更大的模型，或在“设置 › 上下文”中降低“最大上下文 token”。在此之前，每一轮工具调用向服务器请求的空间都超过其容量，因此它会平移或拒绝请求，KV 缓存随之丢弃。",
  "advisory.overshoot_title":
    "模型的上下文对 Mokun 的设置来说太小：预计 {prompt} 个 token，服务端只有 {window}",
  "advisory.overshoot_detail_lmstudio":
    "请在 LM Studio 的模型加载设置中提高上下文长度，或在“设置 › 上下文”中相应降低“最大上下文 token”。换用上下文更大的模型也可以。",
  "advisory.overshoot_detail_server":
    "请选择上下文更大的模型，在“设置 › 上下文”中将“最大上下文 token”降低到实际提供的大小，或提高服务器的上下文大小（llama-server `--ctx-size`）。",
  "advisory.underuse_title": "仅使用了服务端 {window} 个上下文 token 中的 {prompt} 个",
  "advisory.underuse_detail":
    "提高“设置 → 最大上下文 token”可让对话在压缩前持续更久。压缩会丢失信息，因此未使用的窗口就是浪费的余量。",
  "advisory.spec_title": "{model} 支持推测解码——当前已关闭",
  "advisory.identity_title": "服务器未报告所请求的模型 {model}",
  "advisory.identity_detail":
    "唯一活动的 {source} 模型是 {observed}。Mokun 不会假定这些 ID 是别名。在依赖目录特定行为之前，请选择所报告的模型 ID 或添加明确的模型引用。",
  "advisory.degraded_title": "{model} 在此端点上以降级模式运行",
  "advisory.degraded_detail":
    "{reasons}。Mokun 仍可在没有它的情况下工作，但强制工具调用或推理可能会变弱。请检查提供商/路由设置，或选择支持它的路由。",
  "harness.rolled_back": "Harness 回滚了工作（{subject}）：{cause}",
  "harness.relaxed_guard": "Harness 放宽了针对 {subject} 的重复防护（{guard}）",
  "harness.demoted_block": "Harness 降级了一项无法验证的拦截（{guard}）",
  "error.detail.model_not_in_list":
    "“{model}”不在 {provider} 当前的模型列表中。请在模型选择器中选择其他模型后重新发送。",
  "plan.refused.decision": "请选择“批准”或“要求修改”。",
  "plan.refused.not_plan_mode": "此聊天已不在计划模式。",
  "plan.refused.generating": "请等待当前回答完成。",
  "plan.refused.no_plan": "没有等待批准的计划。",
  "plan.refused.stale": "更新的计划已取代此计划。",
  "plan.refused.feedback_required": "请先描述你希望的修改。",
  "plan.refused.not_sent": "无法提交对计划的回复，请重试。",
  "plan.refused.answered": "此计划已被回复。",
  "import.error.unreadable": "无法读取所选文件。",
  "import.error.unrecognized": "Mokun 无法读取此导出。",
  "import.error.download_list":
    "这个文件不含聊天，只有 Claude 的下载链接。请在已登录 Claude 的浏览器中打开其中的链接，然后在这里选择下载的 ZIP 文件。链接 24 小时内有效。",
  "design.error.project_not_found": "找不到此设计。",
  "design.error.no_pages": "此设计还没有页面。",
  "design.error.invalid_params": "请求不完整。",
  "design.error.unknown_design_system": "此设计系统已不存在。",
  "design.error.unavailable": "目前无法使用。",
  "design.error.choose_code_folder": "请选择一个代码文件夹。",
  "design.error.code_folder_missing": "所选的代码文件夹不存在。",
  "design.error.code_folder_not_a_folder": "所选路径不是文件夹。",
  "design.error.code_folder_reserved":
    "Mokun 的自有数据存放在此文件夹中。请选择你自己的代码文件夹。",
  "design.error.render_failed": "无法生成预览。",
  "design.error.stale": "此页面在你打开后已发生变化。请重新加载后再试。",
  "design.error.page_not_found": "找不到此页面。",
  "design.error.presentation_not_opened": "无法在设计中打开该演示文稿：{detail}",
  "design.error.page_busy": "请等助手处理完此页面后再试。",
  "design.error.nothing_to_undo": "此页面没有可撤销的更改。",
  "design.error.nothing_to_redo": "此页面没有可重做的更改。",
  "design.error.version_unavailable": "该版本已不可用。",
  "design.error.not_a_copy": "此页面不是其他页面的副本。",
  "design.error.source_gone": "此页面的来源页面已不存在。",
  "design.error.save_failed": "无法保存此更改。",
  "design.error.duplicate_failed": "无法创建此设计的副本。",
  "design.error.name_required": "请输入名称。",
  "design.error.edit_no_text": "请选择一个包含要修改文字的元素。",
  "design.error.edit_not_styleable": "此处无法设置该元素的样式。",
  "design.error.edit_property_refused": "编辑模式不会更改“{property}”。",
  "design.error.edit_value_refused": "“{value}”不是编辑模式可以写入的值。",
  "design.error.edit_not_a_token": "“{name}”不是设计令牌。",
  "design.error.edit_tweak_unknown": "“{id}”不是此页面的微调项。",
  "design.error.edit_tweak_value": "该值不适用于微调项“{id}”。",
  "design.error.edit_text_split": "此文字由页面生成或被标记拆分，请让 Mokun 来修改。",
  "design.error.edit_text_changed": "自你选中后，此文字已发生变化，请重新选择该元素。",
  "design.error.edit_text_ambiguous":
    "此文字在页面中出现了 {count} 次，请告诉 Mokun 你要修改的是哪一处。",
  "design.error.system_folder_required": "请将设计系统放在 artifacts/ 下它自己的文件夹中。",
  "design.error.add_system_failed": "无法添加此设计系统。",
  "design.error.import_failed": "无法导入此设计系统：{detail}",
  "design.error.import_source_missing": "所选项目已不存在。",
  "design.error.import_unsupported":
    "请选择文件夹、.zip 压缩包、Markdown 文件、Figma .fig 文件或 PowerPoint 模板（.pptx、.potx）。",
  "design.error.import_too_many_files": "此文件夹的文件超过 {count} 个。",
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
  "design.error.url_refused": "无法从此处打开该地址：它不是公开网站。",
  "design.error.capture_failed": "无法抓取此网站：{detail}",
  "design.error.compare_host_unconfirmed": "请确认允许 Mokun 打开 {host}。",
  "design.error.compare_failed": "无法与正在运行的应用比较：{detail}",
  "design.error.choose_file": "请选择一个文件。",
  "design.error.too_many_brief_files": "一条消息最多可包含 {count} 个文件。",
  "design.error.attach_failed": "无法附加此文件：{detail}",
  "design.error.edit_target_missing":
    "此元素不在页面源码中（由脚本生成，或位于嵌入内容内），请让 Mokun 来修改。",
  "design.error.edit_not_an_image": "请选择要更改的图片。",
  "design.error.edit_image_refused": "该文件不是页面可显示的图片（PNG、JPEG、WebP、GIF 或 AVIF）。",
  "design.error.deck_not_found": "此页面没有幻灯片，因此没有可编辑的备注。",
  "design.error.deck_slide_not_found": "该幻灯片已不在页面中，请重新加载后重试。",
  "design.error.edit_reorder_unplaceable":
    "无法在不改变页面布局的情况下将此元素移到所选元素旁边，请让 Mokun 来移动。",
  "design.error.edit_align_unplaceable":
    "此处无法对齐所选内容（需要方向合适的 flex 或 grid 父元素），请让 Mokun 来对齐。",
  "design.error.comment_no_anchor": "该评论没有可固定的元素。",
  "design.error.comments_full": "此页面已有 {count} 条评论，请先解决或删除一些。",
  "design.error.handoff_failed": "无法写入应用所需的文件：{detail}",
  "design.error.request_failed": "无法准备该请求：{detail}",
  "design.error.send_failed": "无法发送该请求。",
  "design.error.nothing_to_send": "没有可发送的评论。",
  "design.warning.layout_pictures_partial": "{total} 个版式中只有 {count} 个能渲染为图片。",
  "design.warning.layout_pictures_failed": "版式没有图片：无法渲染（{detail}）。",
  "design.warning.icons_unsafe":
    "{count} 张小型 SVG 图片未收入图标集：其文件含有无法在网页中安全使用的脚本、外部引用、样式或元素。",
  "design.warning.components_capped": "在显示的 {total} 张幻灯片中，只有前 {count} 张成为组件。",
  "design.warning.slide_not_converted": "第 {slide} 张幻灯片没有组件：无法转换（{detail}）。",
  "design.warning.component_pictures_failed": "组件 {range} 没有图片：无法渲染（{detail}）。",
  "design.warning.component_pictures_partial": "{total} 个组件中有 {count} 个无法渲染为图片。",
  "design.warning.code_components_capped":
    "在代码中找到的 {total} 个组件中，只导入了前 {count} 个。",
  "design.warning.code_components_described":
    "{total} 个组件中有 {count} 个仅根据源代码描述，未渲染：{detail}。",
  "design.warning.code_components_dropped":
    "{total} 个组件中有 {count} 个被排除：它们既未渲染，也没有可描述的标记（{detail}）。",
  "design.warning.code_components_tailwind_config":
    "无法完整读取 Tailwind 主题（已跳过配置、插件或 v3 样式表），因此自定义颜色或工具类可能缺失。",
  "design.warning.code_components_tailwind_failed":
    "无法编译 Tailwind 样式，因此组件只保留自身的 CSS：{detail}。",
  "design.warning.native_components_no_picture":
    "{total} 个 SwiftUI 组件中有 {count} 个有网页复刻，但没有真实组件的参考图：{detail}。",
  "design.warning.vector_pictures": "EMF/WMF 矢量图片会作为资源保留，但无法在 HTML 页面中显示。",
  "design.warning.font_embedding_restricted":
    "该包嵌入了 {family}，但字体自身的许可不允许从文档中安装它：没有为其写入字体文件。",
  "design.warning.font_embedding_unsupported":
    "该包嵌入了 {family}，但其字体数据已压缩或采用 Mokun 无法读取的格式：没有为其写入字体文件。",
  "design.warning.figma_no_colors":
    "该 Figma 文件未声明颜色样式或变量；颜色是根据图层的使用方式读取的。",
  "design.warning.figma_fonts_missing":
    ".fig 文件不包含字体：请添加 {families} 的字体文件以加载它们。",
  "design.warning.icon_sheet_failed": "部分图标没有出现在图标总览图中：无法渲染（{detail}）。"
};
