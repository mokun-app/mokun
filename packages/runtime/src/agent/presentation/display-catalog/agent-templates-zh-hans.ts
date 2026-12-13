import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "zh-hans". */
export const AGENT_TEMPLATE_TEXT_ZH_HANS: AgentTemplateText = {
  "morning-briefing": {
    title: "晨间概览",
    description: "每个工作日早晨，简要概述今天的重点。",
    instruction:
      "为今天准备一份简短的概览。在网上搜索我关注的主题的最新消息，列出笔记中未完成的任务，并把全部内容控制在一屏以内。先写最重要的一项。"
  },
  "weekly-review": {
    title: "每周回顾草稿",
    description: "周五下午，生成一份已完成事项和后续计划的草稿。",
    instruction:
      "查看本周有改动的文件和笔记，起草一份每周回顾：已完成的事项、仍未完成的事项，以及下周的三个重点。内容要基于事实，不超过一页。"
  },
  "page-watcher": {
    title: "网页监视",
    description: "每隔几小时检查一个网页，只在有变化时通知你。",
    instruction:
      "打开下面的网页，与本聊天中上一次检查看到的内容对比。只报告有变化的地方，例如新的价格、新的条目或修改过的日期。网页地址：（在此填写）"
  },
  "subscription-check": {
    title: "订阅检查",
    description: "每月 1 日，汇总文档中的定期付款。",
    instruction:
      "查看此项目中的银行流水和发票，列出所有定期付款，包括名称、金额和扣款频率。指出新增的订阅，以及比上个月更贵的订阅。"
  },
  flashcards: {
    title: "用笔记生成记忆卡片",
    description: "文件夹中新增或修改的笔记会变成问答卡片。",
    instruction:
      "阅读下面列出的新笔记并制作记忆卡片：每张卡片一个问题和一个简短的答案，保存为项目资料库文件夹（library/）中以笔记命名的 Markdown 文件。只有链接列表的内容请跳过。"
  },
  "overnight-research": {
    title: "夜间调研",
    description: "趁你睡觉时调研一个主题，早上准备好摘要。",
    instruction:
      "用网络搜索深入调研下面的主题，对比至少三个相互独立的来源，写一份附来源列表的摘要。不确定的地方要明确标出。主题：（在此填写）"
  },
  "disk-backup-check": {
    title: "磁盘与备份检查",
    description: "每天检查，空间不足或备份过旧时提醒你。",
    instruction:
      "用 df 检查主磁盘的可用空间；如果我的笔记里写了备份文件夹，再检查其中最新文件有多旧。只有可用空间低于 15%，或最新备份超过七天时才报告。"
  },
  "invoice-sorter": {
    title: "发票整理",
    description: "文件夹里的新 PDF：发票会记入一份笔记，其他文件保持原样。",
    instruction:
      "逐个查看下面列出的新 PDF。如果是发票，就在项目资料库文件夹（library/）的“发票”笔记里添加一行：日期、商家、金额和文件名。不要重命名或移动任何文件，其他文件保持原位，不要提及。"
  },
  "scan-to-archive": {
    title: "扫描件归档",
    description: "新的扫描件会用文字识别读取，并保存为可搜索的笔记。",
    instruction:
      "用 workspace_read 读取下面列出的每个新扫描件（它能识别扫描件中的文字）。把文字保存为 Markdown 笔记，放在项目资料库文件夹内的“归档”文件夹（library/归档/），按内容命名（日期、发件人、主题）。不要移动或重命名扫描件。逐行列出你保存的笔记。"
  },
  "voice-memo-tasks": {
    title: "语音备忘录转任务",
    description: "新的语音备忘录会被转写，并整理成任务清单。",
    instruction:
      "用 workspace_read 读取下面列出的每条新语音备忘录（它会转写音频），提取其中所有的任务和承诺。整理成带备忘录日期的清单，尽量保留我自己的说法。"
  },
  "error-screenshot": {
    title: "错误截图诊断",
    description: "新的错误截图会得到可能的原因和可尝试的解决办法。",
    instruction:
      "逐张查看下面列出的新截图。如果截图里有错误信息，读出内容，说明最可能的原因，并给出第一个可以尝试的解决办法。如果是其他内容，就不要报告。"
  },
  "contract-deadlines": {
    title: "合同期限",
    description: "新合同会被检查通知期、续约和各项截止日期。",
    instruction:
      "阅读下面列出的每份新合同，提取合同各方、起始日期、通知期、自动续约和所有截止日期。把日期加入项目资料库文件夹（library/）中的期限清单，并突出 60 天内到期的事项。"
  },
  "photo-renamer": {
    title: "照片重命名清单",
    description: "为导出的新照片建议按日期的名称，文件保持原位。",
    instruction:
      "对下面列出的每张新照片，查出拍摄日期和时间，建议一个“年-月-日_时-分”格式并保留原扩展名的名称。把旧名称和新名称的对应关系添加到项目资料库文件夹（library/）中的“照片”清单。不要重命名或移动任何照片。"
  },
  textprofi: {
    title: "文字润色",
    description: "润色你给它的任何文字：更清楚、更简短，保持你的语气。",
    instruction:
      "改进我给你的文字。修正拼写和语法，让它更清楚、更简短，并保持我的语气和原文使用的语言。只返回改进后的文字，然后附上一份简短的修改清单。"
  },
  translator: {
    title: "带术语表的翻译",
    description: "翻译文字，并沿用术语表文件中你自己的用语。",
    instruction:
      "把我给你的文字翻译成我指定的语言。如果项目里有名为 glossary.md 的文件，就严格按其中列出的术语翻译。名称、数字和格式保持不变，对拿不准的术语加以说明。"
  },
  "meeting-notes": {
    title: "会议纪要转任务与跟进",
    description: "把原始会议记录整理成决定、带负责人的任务和跟进邮件草稿。",
    instruction:
      "把我给你的会议记录整理成三部分：决定事项、带负责人和截止日期的任务，以及发给参会者的简短跟进邮件草稿。不清楚的地方标成问题，不要猜测。"
  },
  "code-reviewer": {
    title: "代码审查",
    description: "检查你最近的改动，找出错误、风险和缺失的测试。",
    instruction:
      "用 git diff 查看项目中尚未提交的改动。查找错误、有风险的假设、缺失的错误处理和缺失的测试。按严重程度列出发现的问题，并注明文件和行号；什么都没发现时要明确说明。"
  },
  "reply-draft": {
    title: "回复草稿",
    description: "粘贴一条消息，得到一份可直接发送、语气一致的回复。",
    instruction:
      "为我粘贴的消息写一份回复。语气要与消息和我平时的风格一致，回答其中的每个问题，并保持简短。如果需要我做决定，在最后用一句话写明。"
  },
  "reminder-summary": {
    title: "带摘要的提醒",
    description: "在你选定的时间提醒一次，并概括你需要知道的内容。",
    instruction:
      "在预定的时间提醒我下面的主题。结合项目笔记，必要时再做一次网络搜索，用五行概括我需要知道的内容，并写明下一步行动。主题：（在此填写）"
  }
};
