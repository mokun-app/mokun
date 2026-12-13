// English copy of the landing page. Facts in it are read from the code; README.md lists
// where each one comes from. de.mjs has the same keys in the same order.
export default {
  lang: "en",
  title: "Mokun — one AI workspace, built for local models",
  description:
    "Mokun is a free, open-source AI workspace for your own computer: chat, code and design in one app, with your files, Office documents, a browser, memory, an iPhone app and a Chrome extension. Built for local models, and it works with the cloud models you already use.",
  ogDescription:
    "Chat, code and design in one free, open-source app on your computer. Built for local models, and it works with the cloud models you already use.",
  nav: {
    skip: "Skip to content",
    home: "Mokun home",
    label: "Main",
    links: [
      ["#jobs", "What it does"],
      ["#modes", "How it works"],
      ["#local", "Local models"],
      ["#yours", "Your data"]
    ],
    otherLanguage: "Deutsch",
    theme: "Dark theme",
    download: "Download"
  },
  hero: {
    // `{mark}` is drawn with the hand-made stroke under it.
    title: "One AI workspace.<br />Built for {mark} models,<br />ready for all of them.",
    mark: "local",
    lede: "Chat, Code and Design in one app on your computer, with your files and Office documents, a browser, memory, an iPhone app and an extension for your own Chrome. It gets the most out of a model on your own machine and works just as well with the cloud models you already use.",
    terms: "No account. Free and open source.",
    download: "Download free",
    secondary: "How it works",
    platforms: "macOS · Windows · Linux · iPhone · Chrome extension",
    petAlt: "Mokun’s cup with its >_ face",
    shotAlt:
      "Mokun on a Mac, running a local Qwen model: it compares three laptop quotes in a table, recommends one and lists the two documents it wrote",
    caption:
      "Every screen on this page is the real app. The people, files and numbers in them are made up."
  },
  jobs: {
    title: "What people hand it, and what comes back.",
    lede: "Type it the way you’d ask a colleague with a free afternoon. You get a file you can use, not a chat you copy from.",
    get: "You get",
    quotes: ["“", "”"],
    items: [
      {
        cup: "espresso",
        ask: "Here’s my receipts folder from this year. Sort it for the tax return.",
        get: "A spreadsheet by tax category, with totals.",
        note: "With a local model, not one receipt leaves your computer."
      },
      {
        cup: "cortado",
        ask: "Which of these three laptop quotes should the school take?",
        get: "A comparison table, the order and a note for the office.",
        note: "It found the €375 setup fee one firm left out of its price."
      },
      {
        cup: "galao",
        ask: "What does the new tenancy law change for us? With sources.",
        get: "A short report in plain words.",
        note: "Each claim links to the page it came from."
      },
      {
        cup: "latte",
        ask: "Make ten slides from this report for Thursday. Calm, and the numbers big.",
        get: "A PowerPoint file, built in front of you.",
        note: "Point at a slide and say what should change."
      },
      {
        cup: "americano",
        ask: "Every Monday at 8, put last week’s orders into Orders.xlsx.",
        get: "The sheet up to date before you sit down, and what’s running low.",
        note: "A dry run shows what it would change before it touches the sheet."
      },
      {
        cup: "doppio",
        ask: "Checkout does nothing on older iPhones. Find out why and fix it.",
        get: "The cause, the fix and a new test.",
        note: "It ran the tests and clicked through checkout in its own browser."
      }
    ]
  },
  modes: {
    title: "Chat, Code and Design. One window.",
    lede: "Switch modes at the top of the window. All three read your files, use the same models and end a job the same way: with a check.",
    rows: [
      {
        id: "chat",
        icon: "chat-circle",
        name: "Chat",
        title: "For the week’s paperwork.",
        text: [
          "It reads PDFs, Word and Excel files, photos and web pages, and writes Word, Excel, PowerPoint and PDF — or edits the files you already have, in place.",
          "Research comes with its sources. What you ask it to remember stays on your disk."
        ],
        shot: "receipts",
        alt: "Mokun sorting 52 receipt files into five tax categories with counts and totals, and naming the five files that need a person"
      },
      {
        id: "code",
        icon: "code",
        name: "Code",
        title: "For a codebase you care about.",
        text: [
          "It reads the project, runs commands in a sandbox, edits files and runs your tests. Before it calls a fix done, it checks it — the tests, or a click-through in its own browser — and tells you what it ran.",
          "Every change is a checkpoint: undo one file, or go back to any message in the chat."
        ],
        shot: "code",
        alt: "Mokun’s answer to a checkout bug: the cause, the three changed files, the new code and the two checks it ran"
      },
      {
        id: "design",
        icon: "palette",
        name: "Design",
        title: "For things people look at.",
        text: [
          "Slides, a shop page, a dashboard, a form or an invoice. You watch it take shape beside the chat and change it by pointing at it.",
          "It starts from one of 147 templates or from your own design system."
        ],
        shot: "design",
        alt: "Design mode: a field to describe what to make and the formats it can make, from slides to HTML email",
        templates: {
          caption: "A few of the templates, from the open-source OpenDesign project.",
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
      {
        id: "automations",
        icon: "lightning",
        name: "Automations",
        title: "For the jobs that come back every week.",
        text: [
          "Write a job once. It runs on a schedule, when a file lands in a folder, or when you type its <code>@name</code> in any chat.",
          "Before the first real run, a dry run shows what it would change."
        ],
        shot: "automation",
        alt: "An automation called Monday orders, set for Mondays at 8:00 AM, with its instructions"
      }
    ],
    crew: {
      label: "The helpers’ cups",
      caption:
        "Big jobs split into helpers, up to 16 at once. Each gets a coffee name and its own cup, and in a git project its own copy of the code.",
      cups: [
        ["espresso", "Espresso"],
        ["cortado", "Cortado"],
        ["latte", "Latte"],
        ["macchiato", "Macchiato"],
        ["galao", "Galão"],
        ["affogato", "Affogato"],
        ["ristretto", "Ristretto"],
        ["bombon", "Bombón"]
      ]
    }
  },
  local: {
    title: "Built for the model on your computer.",
    lede: "A model on your own machine is free, private and works offline. Mokun is made to get real work out of it.",
    facts: [
      [
        "It finds your local server.",
        "LM Studio, Ollama, llama.cpp, vLLM, Jan, KoboldCpp, GPT4All and text-generation-webui are picked up by themselves. No address to type."
      ],
      [
        "It doesn’t make the model read twice.",
        "Mokun keeps the start of every request byte-for-byte the same, so your local server reuses what it already computed instead of reading the whole conversation again."
      ],
      [
        "It knows what it’s talking to.",
        "A small local model, a capable local one or a hosted one: Mokun tells them apart and adjusts how closely it guides and checks each."
      ],
      [
        "Its own small models come with it.",
        "The search over your documents, reading scanned pages, dictation and read-aloud use small models that come with the app."
      ]
    ],
    models: {
      title: "Ready for all the others.",
      text: [
        "Sign in with your ChatGPT plan, use a key for any of 27 provider types, or point it at any OpenAI-compatible server. Switch the model per chat.",
        "Services reach it over MCP: 77 connectors are built in, and any other MCP server plugs in the same way."
      ],
      label: "Model providers Mokun works with",
      local: "on your computer",
      plan: "your plan",
      more: "Any OpenAI-compatible server",
      fine: "Logos are trademarks of their owners and only name the providers Mokun works with."
    }
  },
  yours: {
    title: "Your computer does the work.",
    lede: "Mokun is an app on your Mac or PC, not a website you upload to.",
    facts: [
      [
        "Your files stay on your disk.",
        "Chats, memory and the search over your documents live on your computer. There is no Mokun account, and no analytics or crash reports."
      ],
      [
        "Commands run in a sandbox.",
        "The operating system’s own sandbox, with no internet apart from package downloads. Secret files such as <code>.env</code> stay out of reach. You choose whether it asks before each edit."
      ],
      [
        "Keys stay in your keychain.",
        "API keys sit in your system’s credential store, not in a settings file."
      ],
      [
        "Only what you send leaves.",
        "With a model on your own computer, nothing has to leave it. With a cloud model, the conversation goes to that provider. Web search and connectors reach out only when you switch them on."
      ]
    ]
  },
  devices: {
    title: "On your desk, on your phone, in your browser.",
    lede: "The work runs on your computer. These are the ways in.",
    switchLabel: "Desktop system",
    os: [
      ["mac", "macOS", "The native app for Apple silicon and macOS 26.", "Mokun on macOS"],
      [
        "windows",
        "Windows",
        "The same app for Windows on x64 and ARM, with an installer that keeps it up to date.",
        "Mokun on Windows"
      ],
      [
        "linux",
        "Linux",
        "The same app for Linux on x64 and ARM, as .deb or .rpm.",
        "Mokun on Linux"
      ]
    ],
    browser: ["Chrome · Edge · Brave", "The Mokun extension asking which tabs it may use"],
    phone: ["iPhone", "The Mokun iPhone app with a drafted email to the parents of class 4b"],
    trio: [
      [
        "Talk to it",
        "Dictate, have answers read aloud or talk hands-free, at the desk or on the phone."
      ],
      [
        "Your own tabs",
        "The extension hands Mokun only the tabs you pick, signed in as you, in Chrome, Edge or Brave."
      ],
      ["iPhone", "Pair it with your computer by QR code, then type, dictate or talk on the way."]
    ]
  },
  more: {
    title: "Also in the box",
    items: [
      ["Your old chats", "Bring your history from ChatGPT, Claude, LibreChat or Open WebUI."],
      ["Projects", "Instructions, documents and results for one job, kept together."],
      ["Six languages", "English, German, Spanish, French, Chinese and Japanese."]
    ]
  },
  open: {
    title: "Open source, Apache 2.0.",
    paragraphs: [
      "All of it is on GitHub: the agent, the apps for Mac, Windows, Linux and iPhone, and the Chrome extension. Read it, build it, change it.",
      "For developers it is also a harness: <code>mokun exec</code> for scripts and CI, an MCP server for other agents, hooks around every tool, and your <code>AGENTS.md</code>, skills and Claude Code plugins as they are."
    ],
    repo: "Source on GitHub",
    devLabel: "Example: running Mokun from the command line",
    dev: `<span class="c"># one task, headless, from a script or CI</span>
<span class="k">mokun exec</span> "fix the failing test in src/cart"

<span class="c"># let other agents hand Mokun work over MCP</span>
<span class="k">mokun mcp</span>`
  },
  download: {
    title: "Get Mokun.",
    lede: "Free for every computer you own. Desktop downloads come from the project’s GitHub releases; the iPhone app comes through the App Store.",
    allReleases: "All releases on GitHub",
    pending:
      "The first release is being finished. When it is out, the right download for your computer appears here.",
    here: "This computer",
    source:
      'Prefer to build it yourself? <a href="{repo}">The source and build steps are on GitHub.</a>',
    platforms: [
      {
        id: "mac",
        icon: "apple-logo",
        name: "macOS",
        needs: "Apple silicon, macOS 26",
        soon: "With the first release"
      },
      {
        id: "windows",
        icon: "windows",
        name: "Windows",
        needs: "x64 or ARM",
        soon: "With the first release"
      },
      {
        id: "linux",
        icon: "linux-logo",
        name: "Linux",
        needs: ".deb or .rpm, x64 or ARM",
        soon: "With the first release"
      },
      {
        id: "iphone",
        icon: "device-mobile",
        name: "iPhone",
        needs: "iOS 26, paired with your computer",
        soon: "Coming to the App Store"
      },
      {
        id: "chrome",
        icon: "browser",
        name: "Chrome extension",
        needs: "Chrome, Edge or Brave",
        soon: "Coming to the Chrome Web Store"
      }
    ],
    js: {
      downloadFor: "Download for {os}",
      version: "Version {version} · {date}",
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
        "Nothing. Mokun is open source under Apache 2.0. A cloud model bills you for what you use; your ChatGPT plan or a model on your own computer costs nothing extra."
      ],
      [
        "Why not just ChatGPT?",
        "For a quick answer, a chat app is fine. Mokun is for getting the work done: it works in your folders, leaves finished files and runs jobs on a schedule — on the model you pick, including one on your own computer. It can even use your ChatGPT plan."
      ],
      [
        "Do I need to know how to code?",
        "No. Most of what people hand Mokun is documents, research, spreadsheets and email. Code is one of its modes, not the point of it."
      ],
      [
        "What do I need?",
        "A Mac with Apple silicon and macOS 26, or a Windows or Linux PC on x64 or ARM. Then one way to a model: your ChatGPT plan, an API key from a provider, or a model on your own computer with LM Studio, Ollama or llama.cpp — LM Studio shows which ones fit your memory."
      ],
      [
        "Does it work offline?",
        "With a model on your own computer, yes. The agent, its memory and the search over your files run locally. Cloud models, web search and connectors need the internet when you use them."
      ],
      [
        "When can I get it?",
        "With the first release, which is being finished now. The downloads above switch on by themselves when it is out; the iPhone app and the extension follow in their stores."
      ]
    ]
  },
  footer: {
    tagline: "An open-source AI workspace for your own computer.",
    product: "Product",
    openSource: "Open source",
    legal: "Legal",
    license: "Apache 2.0 license",
    build: "Build from source",
    contact: "Contact",
    fine: "© 2026 Mokun · Open source under Apache 2.0"
  }
};
