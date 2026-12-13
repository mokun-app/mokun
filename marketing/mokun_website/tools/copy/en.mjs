// English copy of the landing page. Facts in it are read from the code; README.md lists
// where each one comes from.
export default {
  lang: "en",
  title: "Mokun — an AI workspace on your own computer",
  description:
    "Mokun is a free, open-source AI workspace on your own computer: it reads your files, researches, writes documents and slides, fixes code and runs jobs on a schedule — with the model you choose. Mac, Windows, Linux, iPhone and your Chrome.",
  ogDescription:
    "Free and open source. It reads your files, researches, writes, builds and checks — with the model you choose. Mac, Windows, Linux, iPhone and your Chrome.",
  nav: {
    skip: "Skip to content",
    home: "Mokun home",
    label: "Main",
    links: [
      ["#day", "A day with it"],
      ["#why", "Why not a chat app"],
      ["#need", "What you need"],
      ["#open", "Open source"]
    ],
    otherLanguage: "Deutsch",
    theme: "Switch theme",
    download: "Download"
  },
  hero: {
    logoAlt: "Mokun logo: a smiling coffee cup with a terminal prompt",
    title: "An AI workspace on your own computer.",
    lede: "Give it a folder, a question or a chore. Mokun reads your files, looks things up, writes the letter, the spreadsheet or the slides, fixes the code and runs jobs on a schedule — with the model you choose, on your machine or in the cloud. Free and open source.",
    download: "Download",
    day: "Watch a day",
    where: "Mac, Windows and Linux. An iPhone app. An extension for your own Chrome.",
    asksLabel: "Things people ask Mokun",
    asks: [
      "What changed between these two versions of the lease?",
      "Sort my receipts for the tax return.",
      "Which of these three laptop quotes should the school take?",
      "Find tile shops near me that open on Saturdays.",
      "The checkout button does nothing on older iPhones.",
      "Every Monday, put last week’s orders into the sheet.",
      "Turn tonight’s notes into an email to the other parents.",
      "Make ten slides out of this report for Thursday.",
      "Compare our parcel prices with three carriers."
    ]
  },
  day: {
    eyebrow: "A day with Mokun",
    title: "Mara’s Monday, in the order she handed it over.",
    intro:
      "Mara teaches year 4 and helps run her partner’s linen shop. The screenshots are the real app; Mara, the shop and every number in them are made up.",
    scenes: [
      {
        hour: "morning",
        label: "7:48, school laptop",
        time: "7:48",
        meta: "School laptop · Windows",
        ask: "The three quotes for the new classroom laptops are in Quotes/. Which one should we take? Then write the order to the winner.",
        notes: [
          "It reads the three PDFs, adds the setup fee one firm left out of its headline price, and says why it would still pay €120 more for another.",
          "The order and a note for the school office are in the project before the bell."
        ],
        alt: "Mokun on Windows: a comparison table of three laptop quotes, a recommendation and the two documents it created"
      },
      {
        hour: "morning",
        label: "8:00, the Monday job",
        time: "8:00",
        meta: "Runs by itself · every Monday",
        ask: "Go through last week’s orders in the shop inbox, add them to Orders.xlsx and tell me which products are running low.",
        notes: [
          "Written once, it now runs on its own — on a schedule, when a file lands in a folder, or when she types <code>@monday-orders</code> in any chat.",
          "The dry run showed what it would do before it touched the sheet."
        ],
        alt: "An automation called Monday orders, scheduled for Mondays at 8:00, with its instructions"
      },
      {
        hour: "noon",
        label: "12:35, slides",
        time: "12:35",
        meta: "Mac · lunch break",
        ask: "Make slides out of my reading-hour notes for Thursday’s team meeting. Calm, and the numbers big.",
        notes: [
          "Design mode builds them beside the chat. She points at a slide and says what should change, looks at a darker variant, and takes a PowerPoint file to the meeting.",
          "The same mode makes a shop page, a dashboard, a form or an invoice."
        ],
        alt: "Design mode: a field to describe what to make and the formats Mokun can make, from slides to HTML email"
      },
      {
        hour: "afternoon",
        label: "16:10, in her own Chrome",
        time: "16:10",
        meta: "Her own Chrome · Mokun extension",
        ask: "Print the parcel labels for today’s orders.",
        notes: [
          "The parcel site has no API, and she is already signed in there. With the Mokun extension she hands over exactly the tabs she picks — here the shop group — and watches it click through.",
          "It works in Chrome, Edge and Brave."
        ],
        alt: "The Mokun extension asking which tabs to share: the Shop tab group is selected"
      },
      {
        hour: "afternoon",
        label: "17:45, the shop’s code",
        time: "17:45",
        meta: "Mac · the shop’s code",
        ask: "Two customers say the checkout button does nothing on their iPhone. It works for me. Find out why and fix it.",
        notes: [
          "It finds a line Safari before 16.4 can’t read, replaces it, runs the tests and clicks through the checkout in its own browser before it calls the job done.",
          "Meanwhile sub-agents — named after coffee — check the product photos and the parcel prices."
        ],
        alt: "Code mode: the cause of the checkout bug, the changed files, the code and the checks that ran",
        altAside: "Sub-agents Cortado and Bombon running, Latte done with its report"
      },
      {
        hour: "dusk",
        label: "19:05, on the tram",
        time: "19:05",
        meta: "iPhone · on the tram home",
        ask: "Turn my notes from tonight’s parents’ evening into a short email to the other parents. Friendly, and no children’s names.",
        notes: [
          "The iPhone app talks to Mokun on her computer at home, so the phone has the same models, files and projects. She can type, dictate, or switch to talk mode and just speak."
        ],
        alt: "The Mokun iPhone app with the drafted email to the parents of class 4b"
      },
      {
        hour: "night",
        label: "21:02, kitchen table",
        time: "21:02",
        meta: "Mac · kitchen table",
        ask: "Here’s my receipts folder from this year. Sort it for the tax return and tell me what’s missing.",
        notes: [
          "Fifty-two PDFs and phone photos become one spreadsheet, with its own sheet for the five it couldn’t place.",
          "None of them left the Mac: the model runs on it."
        ],
        alt: "Receipts sorted into five categories with counts and totals"
      }
    ],
    templates: {
      caption:
        "A few of the 147 templates Design starts from — or it follows your own design system. Templates from the open-source OpenDesign project.",
      items: [
        ["html-ppt-taste-editorial", "Editorial slides template"],
        ["meeting-notes", "Meeting notes template"],
        ["finance-report", "Financial report template"],
        ["invoice", "Invoice template"],
        ["mobile-app", "Phone screen template"],
        ["magazine-poster", "Magazine poster template"]
      ]
    }
  },
  why: {
    title: "Why not just ChatGPT?",
    paragraphs: [
      "If you want an answer to a question, a chat app is fine. Mokun is for when you want the work done: it opens the folder on your computer, reads the forty files in it, and leaves a finished document, spreadsheet or fixed codebase where you need it — not a reply you copy out of a window.",
      "It also keeps going without you. Jobs run on a schedule or when a file lands in a folder, it can work in your own signed-in browser tabs, and before it says “done” it checks its own result.",
      "And you choose the model. A free one that runs on your own computer, any of the big cloud models, or <strong>your existing ChatGPT plan</strong> — sign in with it and Mokun works with it."
    ]
  },
  everywhere: {
    eyebrow: "Every screen she owns",
    title: "The same workspace on the Mac, the PC, the phone and in Chrome.",
    intro:
      "One Mokun does the work; each device is a way in. Chats, projects and files are the same wherever she opens them.",
    mac: ["macOS", "The native app, for Apple silicon and macOS 26.", "Mokun on macOS"],
    phone: ["iPhone", "Pairs with your computer by QR code.", "The iPhone app's list of chats"],
    pc: ["Windows and Linux", "The same app, for x64 and ARM.", "Mokun on Linux"],
    chrome: [
      "Chrome, Edge, Brave",
      "Lets Mokun work in tabs you pick, signed in as you.",
      "The Mokun extension for Chrome"
    ]
  },
  local: {
    eyebrow: "Your models",
    title: "It runs on the model you pick — the one on your laptop counts.",
    intro:
      "LM Studio, Ollama or llama.cpp on your own machine, or OpenAI, Anthropic, Gemini and two dozen other providers. You can switch per chat.",
    chartLabel:
      "Illustration: with a stable prompt, each turn reuses what the server already computed and reads only the new part",
    turn: "Turn",
    legendHit: "Reused from the server’s cache",
    legendNew: "Read this turn",
    paragraphs: [
      "<strong>Small local models get real work done.</strong> Mokun keeps what it sends to the model byte-for-byte the same from turn to turn, so a local server reuses what it already computed instead of reading the whole conversation again.",
      "It adjusts how firmly it guides the model to the model in front of it, and finds the servers running on your machine without being told:"
    ]
  },
  trust: {
    title: "What stays yours.",
    items: [
      [
        "Your files",
        "Chats, memory and the search over your documents live on your disk. No Mokun account, no usage reporting."
      ],
      [
        "Your keys",
        "API keys sit in your system’s credential store. Secret files such as <code>.env</code> stay closed to the agent unless you open one."
      ],
      [
        "Your say",
        "Commands run in the operating system’s sandbox, offline by default. You choose whether it asks before edits or just works."
      ],
      [
        "Your undo",
        "Every change it makes is a checkpoint. Go back one file, or to any message in the chat."
      ]
    ]
  },
  need: {
    eyebrow: "What you need",
    title: "A computer, and one way to reach a model.",
    intro:
      "Nothing to sign up for at Mokun. Pick the computer, then pick where the thinking happens.",
    columns: [
      {
        title: "A computer",
        items: [
          "<b>Mac</b> with Apple silicon and macOS 26",
          "<b>Windows</b> on x64 or ARM",
          "<b>Linux</b> on x64 or ARM, as .deb or .rpm"
        ]
      },
      {
        title: "A model — one of three",
        items: [
          "<b>Your ChatGPT plan.</b> Sign in with it; no API key needed.",
          "<b>An API key</b> from OpenAI, Anthropic, Gemini, OpenRouter, DeepSeek or another provider. You pay them for what you use.",
          "<b>A model on your own machine</b> with LM Studio, Ollama or llama.cpp. Free and fully offline; it needs enough memory for the model — LM Studio shows which ones fit."
        ]
      },
      {
        title: "Optional",
        items: [
          "<b>iPhone</b> with iOS 26, paired with your computer",
          "<b>Chrome, Edge or Brave</b> for the extension",
          "<b>Connectors</b> to the services you already use"
        ]
      }
    ]
  },
  open: {
    eyebrow: "Open source",
    title: "Free, Apache 2.0, and built in the open.",
    paragraphs: [
      "Mokun’s full source is on GitHub under the Apache 2.0 license: the agent, the apps for Mac, Windows, Linux and iPhone, and the Chrome extension. Read it, build it, change it.",
      "For developers it is also a harness to build on: an MCP server for other agents, <code>mokun exec</code> for scripts and CI, hooks around every tool, and your <code>AGENTS.md</code>, skills and Claude Code plugins as they are."
    ],
    repo: "Source on GitHub",
    devLabel: "Example: running Mokun from the command line",
    dev: `<span class="c"># one task, headless, from a script or CI</span>
<span class="k">mokun exec</span> "fix the failing test in src/cart and run the suite"

<span class="c"># let other agents hand Mokun work over MCP</span>
<span class="k">mokun mcp</span>`
  },
  more: {
    title: "The rest of the toolbox",
    paragraphs: [
      "It researches with sources, reading the pages and tying each claim to where it came from. It writes Word, Excel, PowerPoint and PDF files, or edits the ones you have in place. It remembers what you tell it to and finds it again on your own machine.",
      "Projects keep instructions, documents and results together. You can dictate, have answers read aloud, or talk to it hands-free. 77 connectors reach the services you use, signed in with their own login.",
      "You can bring your history from ChatGPT or Claude. It speaks English, German, Spanish, French, Chinese and Japanese. A backup is one file on your disk, with a password if you want one."
    ]
  },
  download: {
    eyebrow: "Download",
    title: "Free. For every computer you own.",
    intro:
      "Mokun is open source under Apache 2.0. Downloads come from the project’s GitHub releases; the iPhone app comes through the App Store.",
    allReleases: "All releases on GitHub",
    pending:
      "The first release is being finished. When it is out, the right download for your computer appears here.",
    source:
      'Prefer to build it yourself? <a href="{repo}">The source and build steps are on GitHub.</a>',
    platforms: [
      {
        id: "mac",
        name: "macOS",
        needs: "Apple silicon, macOS 26",
        soon: "With the first release"
      },
      { id: "windows", name: "Windows", needs: "x64 or ARM", soon: "With the first release" },
      {
        id: "linux",
        name: "Linux",
        needs: ".deb or .rpm, x64 or ARM",
        soon: "With the first release"
      },
      {
        id: "iphone",
        name: "iPhone",
        needs: "iOS 26, paired with your computer",
        soon: "Coming to the App Store"
      },
      {
        id: "chrome",
        name: "Chrome extension",
        needs: "Chrome, Edge or Brave",
        soon: "Coming to the Chrome Web Store"
      }
    ],
    js: {
      downloadFor: "Download for {os}",
      version: "Version {version} · {date}",
      pending:
        "The first release is being finished. When it is out, the right download for your computer appears here.",
      os: { mac: "macOS", windows: "Windows", linux: "Linux" },
      arm: "ARM",
      x64: "x64"
    }
  },
  faq: {
    title: "Questions",
    items: [
      [
        "What does it cost?",
        "Nothing. Mokun is open source under Apache 2.0. If you use a cloud model, that provider bills you for what you use; your ChatGPT plan or a model on your own computer costs nothing extra."
      ],
      [
        "Do I need to know how to code?",
        "No. Most of what people hand Mokun is documents, research, spreadsheets and email. Code is one of its modes, not the point of it."
      ],
      [
        "Does it need the internet?",
        "Not with a model on your own computer. The agent, its memory and the search over your files run locally. Cloud models, web search and connectors are there when you turn them on."
      ],
      [
        "What leaves my machine?",
        "Only what you send to a model provider or a tool you switched on. There is no Mokun account and no usage reporting."
      ],
      [
        "When can I get it?",
        "With the first release, which is being finished now. The downloads above switch on by themselves when it is out; the iPhone app follows in the App Store."
      ]
    ]
  },
  closing: {
    title: "Coffee first, then magic.",
    text: "Free and open source, for Mac, Windows, Linux and the iPhone.",
    download: "Download",
    github: "Star it on GitHub"
  },
  footer: {
    license: "Open source · Apache 2.0",
    label: "Legal",
    contact: "Contact"
  }
};
