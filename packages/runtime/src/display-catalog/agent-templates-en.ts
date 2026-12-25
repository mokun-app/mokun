import type { AgentTemplateText } from "./agent-template-text-types.js";

/** The bundled agent templates in the catalog language "en". */
export const AGENT_TEMPLATE_TEXT_EN: AgentTemplateText = {
  "morning-briefing": {
    title: "Morning briefing",
    description: "A short overview of what matters today, every weekday morning.",
    instruction:
      "Prepare a short briefing for today. Search the web for news on the topics I follow, list open tasks from my notes, and keep the whole thing to one screen. Start with the most important item."
  },
  "weekly-review": {
    title: "Weekly review draft",
    description: "Friday afternoon: a draft of what got done and what is next.",
    instruction:
      "Look at the files and notes that changed this week and draft a weekly review: what got done, what is still open, and three priorities for next week. Keep it factual and under one page."
  },
  "page-watcher": {
    title: "Page watcher",
    description: "Checks a web page every few hours and tells you only when something changed.",
    instruction:
      "Open the page below and compare it with what you saw on the previous check in this chat. Report only what changed, such as a new price, a new entry or a changed date. Page address: (enter it here)"
  },
  "subscription-check": {
    title: "Subscription check",
    description: "On the 1st of each month: which recurring payments are in your documents.",
    instruction:
      "Go through the bank statements and invoices in this project and list every recurring payment: name, amount and how often it is charged. Point out anything that is new or more expensive than last month."
  },
  flashcards: {
    title: "Flashcards from notes",
    description: "New or changed notes in a folder become question-and-answer cards.",
    instruction:
      "Read the new notes listed below and write flashcards from them: one question and one short answer per card, in a Markdown file named after the note in the project's library folder (library/). Skip anything that is only a list of links."
  },
  "overnight-research": {
    title: "Overnight research",
    description: "Researches a topic while you sleep and has a summary ready in the morning.",
    instruction:
      "Research the topic below thoroughly with web searches, compare at least three independent sources and write a summary with the sources listed. Mark clearly what is uncertain. Topic: (enter it here)"
  },
  "disk-backup-check": {
    title: "Disk and backup check",
    description: "Daily: warns when free space runs low or the last backup is old.",
    instruction:
      "Check the free space of the main disk with df and, if a backup folder is named in my notes, how old its newest file is. Report only if free space is below 15 percent or the newest backup is older than seven days."
  },
  "invoice-sorter": {
    title: "Invoice sorter",
    description:
      "New PDFs in a folder: invoices are listed in a note, everything else is left alone.",
    instruction:
      "Look at each new PDF listed below. If it is an invoice, add one line to an Invoices note in the project's library folder (library/): date, vendor, amount and the file name. Do not rename or move any file, leave every other file alone and do not mention it."
  },
  "scan-to-archive": {
    title: "Scan to searchable archive",
    description: "New scans are read with text recognition and saved as searchable notes.",
    instruction:
      "Read each new scan listed below with workspace_read, which recognises the text in a scan. Save its text as a Markdown note in an Archive folder inside the project's library folder (library/Archive/), named by its content (date, sender, subject). Do not move or rename the scan. List what you saved in one line each."
  },
  "voice-memo-tasks": {
    title: "Voice memo to tasks",
    description: "New voice memos are transcribed and turned into a task list.",
    instruction:
      "Read each new voice memo listed below with workspace_read, which transcribes audio, and extract every task or commitment from it. Write them as a checklist with the memo's date, and keep my own wording where possible."
  },
  "error-screenshot": {
    title: "Error screenshot to diagnosis",
    description: "A new screenshot of an error gets a likely cause and a fix to try.",
    instruction:
      "Look at each new screenshot listed below. If it shows an error message, read it, name the most likely cause and suggest the first fix to try. If it shows anything else, do not report it."
  },
  "contract-deadlines": {
    title: "Contract deadlines",
    description: "New contracts are scanned for notice periods, renewals and deadlines.",
    instruction:
      "Read each new contract listed below and extract the parties, the start date, the notice period, automatic renewals and every deadline. Add the dates to a deadlines list in the project's library folder (library/) and call out anything due within 60 days."
  },
  "photo-renamer": {
    title: "Photo rename list",
    description:
      "New photo exports get a date-based name proposed in a list; the files stay where they are.",
    instruction:
      "For each new photo listed below, work out its capture date and time and propose a name in the form year-month-day_hour-minute with the original file extension. Add the pairs of old and new names to a Photos list in the project's library folder (library/). Do not rename or move any photo."
  },
  textprofi: {
    title: "Text editor",
    description: "Polishes any text you give it: clearer, shorter, same voice.",
    instruction:
      "Improve the text I give you. Fix spelling and grammar, make it clearer and shorter, and keep my tone and the language it is written in. Return only the improved text, then a short list of what you changed."
  },
  translator: {
    title: "Translator with glossary",
    description: "Translates text and keeps your own terms from a glossary file.",
    instruction:
      "Translate the text I give you into the language I ask for. If the project has a file named glossary.md, use its terms exactly as listed. Keep names, numbers and formatting unchanged and note any term you were unsure about."
  },
  "meeting-notes": {
    title: "Meeting notes to tasks and follow-up",
    description:
      "Turns raw meeting notes into decisions, tasks with owners and a follow-up mail draft.",
    instruction:
      "Turn the meeting notes I give you into three parts: decisions, tasks with an owner and a due date, and a short follow-up email draft to the attendees. Mark anything unclear as a question instead of guessing."
  },
  "code-reviewer": {
    title: "Code reviewer",
    description: "Reviews your latest changes for bugs, risks and missing tests.",
    instruction:
      "Review the uncommitted changes in the project with git diff. Look for bugs, risky assumptions, missing error handling and missing tests. List findings by severity with the file and line, and say plainly when you find nothing."
  },
  "reply-draft": {
    title: "Reply draft",
    description: "Paste a message and get a ready-to-send reply in your tone.",
    instruction:
      "Write a reply to the message I paste. Match the tone of the message and my usual style, answer every question in it, and keep it short. If a decision is needed from me, put it in one sentence at the end."
  },
  "reminder-summary": {
    title: "Reminder with summary",
    description: "Once, at a time you choose: reminds you and summarizes what you need to know.",
    instruction:
      "Remind me of the topic below at the time this is scheduled. Summarize what I need to know in five lines, using the project's notes and, if needed, a web search, and list the next action. Topic: (enter it here)"
  }
};
