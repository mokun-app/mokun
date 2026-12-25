import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "zh-hans". */
export const AGENT_TEMPLATE_TEXT_ZH_HANS: AgentTemplateText = {
  "morning-briefing": {
    title: "晨间概览",
    description: "每个工作日早晨，汇总今天的重点事项。",
    instruction:
      "为今天准备一份简短的概览：上网搜索我所关注主题的最新动态，列出笔记中未完成的任务，并将全部内容控制在一屏以内。最重要的一项放在最前面。"
  },
  "weekly-review": {
    title: "每周回顾草稿",
    description: "周五下午，起草一份已完成事项和后续安排。",
    instruction:
      "查看本周改动过的文件和笔记，起草一份每周回顾，包含已完成事项、未完成事项以及下周的三项重点。内容以事实为准，控制在一页以内。"
  },
  "page-watcher": {
    title: "网页监控",
    description: "每隔几小时检查指定网页，仅在内容变化时通知你。",
    instruction:
      "打开下面的网页，与本聊天中上次检查的结果对比。仅报告有变动的内容，例如价格调整、新增条目或变更的日期。网页地址：（在此填写）"
  },
  "subscription-check": {
    title: "订阅检查",
    description: "每月 1 日，汇总文档中的定期扣款项目。",
    instruction:
      "检查此项目中的银行流水和发票，列出所有定期扣款项目，写明名称、金额和扣款周期。标出新增或较上月涨价的订阅。"
  },
  flashcards: {
    title: "笔记转记忆卡片",
    description: "自动将文件夹中新增或修改的笔记整理成问答卡片。",
    instruction:
      "阅读下面列出的新笔记并制作记忆卡片：每张卡片包含一个问题和一句简短答案，以原笔记同名保存为 Markdown 文件，放在项目资料库（library/）中。若笔记仅包含链接列表，则直接跳过。"
  },
  "overnight-research": {
    title: "夜间调研",
    description: "趁你休息时深入调研指定主题，次日清晨为你准备好摘要。",
    instruction:
      "通过网页搜索深入调研下面的主题，交叉比对至少三个独立来源，撰写一份附带来源清单的摘要，并明确标出尚存不确定的内容。主题：（在此填写）"
  },
  "disk-backup-check": {
    title: "磁盘与备份检查",
    description: "每日检查，在磁盘空间不足或备份过旧时提醒你。",
    instruction:
      "用 df 检查主磁盘的可用空间；如果笔记中记录了备份文件夹，再检查其中最新文件的修改时间。仅当可用空间低于 15% 或最新备份已超过 7 天时才报告。"
  },
  "invoice-sorter": {
    title: "发票整理",
    description: "自动整理文件夹中的新 PDF：将发票记入汇总笔记，其余文件原封不动。",
    instruction:
      "逐一查看下面列出的新 PDF。如果是发票，就在项目资料库（library/）的“发票”笔记中新增一行，记录日期、商家、金额和文件名。不要重命名或移动任何文件，非发票文件保持原样，无需提及。"
  },
  "scan-to-archive": {
    title: "扫描件归档",
    description: "自动识别新扫描件中的文字，并保存为可搜索的笔记。",
    instruction:
      "用 workspace_read 读取下面列出的每份新扫描件（支持文字识别）。将识别出的内容保存为 Markdown 笔记，存入项目资料库内的“归档”文件夹（library/归档/），并按内容命名（日期、发件人、主题）。不要移动或重命名原扫描件，最后逐行列出已保存的笔记。"
  },
  "voice-memo-tasks": {
    title: "语音备忘录转任务",
    description: "自动转写新的语音备忘录，并整理成任务清单。",
    instruction:
      "用 workspace_read 读取下面列出的每条新语音备忘录（支持音频转写），提取其中的所有任务和承诺。按备忘录日期整理成清单，并尽量保留我的原话。"
  },
  "error-screenshot": {
    title: "错误截图诊断",
    description: "自动分析新的错误截图，给出可能原因和首选排查方案。",
    instruction:
      "逐张查看下面列出的新截图。如果包含报错信息，提取错误内容，说明最可能的原因，并给出首选的排查方案。若截图并非报错，则无需报告。"
  },
  "contract-deadlines": {
    title: "合同期限",
    description: "自动检查新合同中的通知期、自动续约条款及各项截止日期。",
    instruction:
      "阅读下面列出的每份新合同，提取签署各方、生效日期、通知期、自动续约条款及所有截止日期。将这些日期记入项目资料库（library/）的期限清单，并重点标出 60 天内到期的事项。"
  },
  "photo-renamer": {
    title: "照片重命名清单",
    description: "按拍摄日期为导出的新照片生成重命名建议清单，原文件保持不变。",
    instruction:
      "查看下面列出的每张新照片的拍摄日期和时间，按“年-月-日_时-分”格式（保留原扩展名）给出重命名建议，并将新旧文件名对照添加到项目资料库（library/）的“照片”清单中。不要重命名或移动任何照片。"
  },
  textprofi: {
    title: "文字润色",
    description: "润色你提供的任何文字：更清晰、更精炼，同时保留原有语气。",
    instruction:
      "润色我发给你的文字：修正错别字与语法问题，使表达更清晰简练，同时保留我的语气和原文语种。先直接给出润色后的正文，再附上一份简短的修改说明。"
  },
  translator: {
    title: "术语表翻译",
    description: "翻译文本，并严格沿用你术语表文件中的专属译法。",
    instruction:
      "将我提供的文本翻译成指定语言。如果项目中存在 glossary.md 文件，请严格按照其中的术语表翻译。保持专有名词、数字和格式不变，并对拿不准的术语作出说明。"
  },
  "meeting-notes": {
    title: "会议纪要整理与跟进",
    description: "将原始会议记录整理为决议事项、明确负责人的任务清单以及跟进邮件草稿。",
    instruction:
      "将我提供的会议记录整理为三部分：决议事项、包含负责人与截止日期的待办任务，以及发给参会者的简短跟进邮件草稿。不明确的地方标注为待确认问题，不要臆测。"
  },
  "code-reviewer": {
    title: "代码审查",
    description: "审查最近的改动，排查缺陷、潜在风险及缺失的测试。",
    instruction:
      "用 git diff 查看项目中尚未提交的改动，重点排查代码缺陷、高风险假设、缺失的错误处理以及遗漏的测试。按严重程度列出问题并注明文件和行号；如未发现问题，请明确说明。"
  },
  "reply-draft": {
    title: "回复草稿",
    description: "粘贴一条消息，生成一份可直接发送且贴合你语气的回复草稿。",
    instruction:
      "为我粘贴的消息起草一份回复：语气兼顾对方来信与我一贯的表达风格，逐一回应其中所有问题，并尽量简洁。如需我拍板或做决定，请在末尾用一句话说明。"
  },
  "reminder-summary": {
    title: "定时摘要提醒",
    description: "在指定时间提醒一次，并简明概括你需要了解的要点。",
    instruction:
      "在预定时间提醒我关注下面的主题。结合项目笔记，必要时补充一次网页搜索，用五行以内概括关键信息，并列出下一步行动。主题：（在此填写）"
  }
};
