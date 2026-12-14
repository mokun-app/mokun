// English copy of the landing page. Facts in it are read from the code; README.md lists
// where each one comes from. de.mjs has the same keys in the same order.
export default {
  lang: "en",
  title: "Mokun — an open-source AI workspace built for local models",
  description:
    "Mokun is a free, open-source agent workspace for your own computer: chat, code and design with your files, Office documents and a browser. It finds LM Studio, Ollama or llama.cpp by itself, keeps your server's cache warm across turns and sizes its prompts to the model. Cloud models work too.",
  ogDescription:
    "An open-source agent for chat, code and design: it finds LM Studio, Ollama or llama.cpp, keeps the cache warm across turns and sizes its prompts to the model. Free, no account.",
  nav: {
    skip: "Skip to content",
    home: "Mokun home",
    label: "Main",
    links: [
      ["#local", "Local models"],
      ["#jobs", "What it does"],
      ["#modes", "How it works"],
      ["#faq", "Questions"]
    ],
    otherLanguage: "Deutsch",
    theme: "Dark theme",
    download: "Download"
  },
  hero: {
    // `{mark}` is drawn with the hand-made stroke under it; `<br />` splits the lines.
    title: "An AI agent<br />that {mark} on your own machine.",
    mark: "fits",
    lede: "Mokun is a free, open-source workspace for chat, code and design. It sizes itself to the model in your LM Studio, Ollama or llama.cpp, and keeps your server’s cache warm instead of making it read the whole conversation again every turn.",
    terms: "Cloud models work too. No account. Apache 2.0.",
    download: "Download free",
    secondary: "How it fits",
    platforms: "macOS · Windows · Linux · iPhone · Chrome extension",
    petAlt: "Mokun’s cup with its >_ face",
    play: "Play the 39-second tour, with sound",
    posterAlt:
      "Mokun’s model picker: LM Studio and vLLM running on this computer, Ollama not running, and a field for any OpenAI-compatible server",
    caption:
      "Every screen in the video and on this page is the real app. The people, files and numbers in them are made up."
  },
  local: {
    title: "Built for the model on your computer.",
    lede: "Much of what makes a local model feel slow or unreliable in an agent is the harness around it. These are the parts Mokun does differently.",
    facts: [
      [
        "It finds your server.",
        "LM Studio, Ollama, llama.cpp, vLLM, Jan, KoboldCpp, GPT4All and text-generation-webui on their usual ports. It reads the context you actually loaded — llama.cpp’s <code>n_ctx</code>, LM Studio’s loaded length — and sizes tool output to fit it."
      ],
      [
        "Your cache keeps working.",
        "Every request starts with the one before it, byte for byte; a test in Mokun’s CI fails the build if anything breaks that. Summaries and helper calls are appended at the end, so your server reuses what it already computed instead of prefilling the whole chat again."
      ],
      [
        "It knows a 9B from a 35B.",
        "It reads the size from the model’s name. Up to 14B, or 14B active for a mixture of experts, it guides more, checks more and asks for whole-file edits; bigger models get room. You can set it per model."
      ],
      [
        "Tool calls that parse.",
        "On a local server, tool schemas go out strict, so llama.cpp can hold the model to them with a grammar. When a model fumbles a call twice, Mokun moves it to a JSON-schema envelope."
      ],
      [
        "Settings from the model card.",
        "Sampling for Qwen 3.6, Gemma 4, GPT-OSS, DeepSeek, GLM, Kimi, Devstral and more comes from each vendor’s card. Thinking on or off goes through the chat template, and images only go to models your server says can see."
      ],
      [
        "Its own small models come with it.",
        "Document search (EmbeddingGemma with a Qwen3 reranker), reading scanned pages (PaddleOCR), dictation (whisper.cpp) and read-aloud (Kokoro) run inside the app, beside your model."
      ]
    ],
    hardware: {
      title: "What to expect from your hardware.",
      text: [
        "Models up to 14B fit on a 16 GB machine and handle chat, documents and small edits, with Mokun watching closely. Agent work across a whole codebase starts to hold up with a 30B-class model such as Qwen3.6-35B-A3B, which wants about 32 GB of memory or VRAM at a 4- or 5-bit quant, plus room for a long context.",
        "A small model still makes mistakes a big cloud model would not. In Code, Mokun calls a fix done only after the build, the type check and the tests pass, so you see the mistakes before you ship them."
      ]
    },
    models: {
      title: "And with any other model.",
      text: [
        "Use a key for any of 27 provider types, point it at any OpenAI-compatible server, or sign in with your ChatGPT plan. Switch the model per chat.",
        "Services reach it over MCP: 77 connectors are built in, and any other MCP server plugs in the same way."
      ],
      label: "Model providers Mokun works with",
      local: "on your computer",
      plan: "your plan",
      more: "Any OpenAI-compatible server"
    },
    stays: {
      title: "What stays on your machine.",
      facts: [
        [
          "Your files and chats.",
          "Chats, memory and the document index live on your disk. There is no Mokun account, and no analytics or crash reports."
        ],
        [
          "Commands, in a sandbox.",
          "The operating system’s own sandbox, offline except for package registries and GitHub. <code>.env</code> and other credential files are kept out."
        ],
        [
          "Keys, in your keychain.",
          "API keys sit in your system’s credential store, not in a settings file."
        ]
      ]
    }
  },
  jobs: {
    title: "What people hand it.",
    lede: "Asks from people who run their own models. What comes back is a file you can use, not a chat to copy from.",
    get: "You get",
    quotes: ["“", "”"],
    items: [
      {
        cup: "espresso",
        who: "A developer with a 24 GB GPU",
        ask: "The cart test fails one run in ten. Find out why and fix it.",
        get: "The cause, the fix and a test that fails without it.",
        note: "It counts as done only when the tests pass in its sandbox."
      },
      {
        cup: "cortado",
        who: "A lawyer who can’t upload client files",
        ask: "Which of these 40 contracts renew on their own before March?",
        get: "A table with the clause, the date and the notice period.",
        note: "Scanned pages are read on the machine. With a local model, no page leaves it."
      },
      {
        cup: "galao",
        who: "A researcher with a folder of papers",
        ask: "Put these 25 papers in one table: method, sample size, main result.",
        get: "An Excel sheet, one row per paper.",
        note: "The search over the folder runs on the small model that comes with the app."
      },
      {
        cup: "americano",
        who: "Someone running a home server",
        ask: "Every night at 2, go through the backup logs and write down what failed.",
        get: "A running list in backups.md, one line per night.",
        note: "A dry run shows what it would do before the first real run."
      },
      {
        cup: "latte",
        who: "A freelancer at tax time",
        ask: "Here’s my receipts folder from this year. Sort it for the tax return.",
        get: "A spreadsheet by tax category, with totals.",
        note: "Photos too blurry to read are listed for you, not guessed."
      },
      {
        cup: "doppio",
        who: "Someone with a talk on Thursday",
        ask: "Make ten slides from this report. Calm, and the numbers big.",
        get: "A PowerPoint file, built in front of you.",
        note: "Point at a slide and say what should change."
      }
    ]
  },
  modes: {
    title: "Chat, Code and Design. One window.",
    lede: "Switch modes at the top of the window. All three read your files and use the same model.",
    rows: [
      {
        id: "chat",
        icon: "chat-circle",
        name: "Chat",
        title: "For the week’s paperwork.",
        text: [
          "It reads PDFs, Word and Excel files, photos and web pages, and writes Word, Excel, PowerPoint and PDF — or edits the files you already have, in place.",
          "Research comes with its sources. Projects keep the instructions and files for one job together."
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
          "It reads the project, runs commands in a sandbox, edits files and runs your build and tests, or clicks through the page in its own browser. Then it tells you what it ran.",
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
          "Slides, a landing page, a dashboard or an invoice, built as a page beside the chat. Point at a part and say what should change, then export to PowerPoint or PDF.",
          "It starts from one of 147 templates or from your own design system."
        ],
        templates: {
          caption: "Six of the 147 templates, from the open-source OpenDesign project.",
          items: [
            ["html-ppt-taste-editorial", "Editorial slides template"],
            ["finance-report", "Financial report template"],
            ["magazine-poster", "Magazine poster template"],
            ["meeting-notes", "Meeting notes template"],
            ["invoice", "Invoice template"],
            ["mobile-app", "Phone screen template"]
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
        "Big jobs split into helpers, up to 16 at once. Each gets a coffee name and its own cup, and when it writes code, its own git worktree.",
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
  devices: {
    title: "On your desk, on your phone, in your browser.",
    lede: "The work runs on your computer. These are the ways in.",
    switchLabel: "Desktop system",
    os: [
      ["mac", "macOS", "The native app for Apple silicon and macOS 26."],
      [
        "windows",
        "Windows",
        "The same app for Windows on x64 and ARM, with an installer that keeps it up to date."
      ],
      ["linux", "Linux", "The same app for Linux on x64 and ARM, as .deb or .rpm."]
    ],
    shotAlt:
      "Mokun compares three laptop quotes in a table, recommends one and lists the two documents it wrote",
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
  open: {
    title: "Open source, Apache 2.0.",
    paragraphs: [
      "All of it is on GitHub: the agent, the apps for Mac, Windows, Linux and iPhone, and the Chrome extension. Read it, build it, change it.",
      "It is also a harness: <code>mokun exec</code> runs a task headless from a script or CI, <code>mokun mcp</code> lets other agents hand it work, hooks wrap every tool, and your <code>AGENTS.md</code>, skills and Claude Code plugins load as they are."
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
    lede: "Free for every computer you own. Desktop builds come from the project’s GitHub releases.",
    allReleases: "All releases on GitHub",
    pending:
      "The first release is being finished. Follow the releases on GitHub to hear when it is out; the right download for your computer then appears here.",
    phone: {
      text: "On your phone? Mokun runs on your computer.",
      share: "Send yourself the link",
      subject: "Mokun, for my computer"
    },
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
      soon: "Follow the first release",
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
        "Nothing. Mokun is open source under Apache 2.0. A model on your own machine costs the power it draws; a cloud model bills you for what you use."
      ],
      [
        "Why not just the chat in LM Studio or Open WebUI?",
        "Those run the model and chat with it, and Mokun uses them as its server. What it adds is what a job needs: your folders, a sandboxed shell, Office files, a browser, schedules, and a check before it says a fix is done."
      ],
      [
        "Does it work offline?",
        "Yes, with a local model. The agent, its memory and the small models for search, scanned pages and dictation all run on your machine. Web search and connectors need the internet, and only reach out when you switch them on."
      ],
      [
        "Do I need to know how to code?",
        "No. Most jobs people hand it are documents, research, spreadsheets and email. Code is one of its three modes."
      ],
      [
        "Can I bring my old chats?",
        "Yes, from ChatGPT, Claude, LibreChat, Open WebUI and LM Studio."
      ],
      [
        "Which languages does the app speak?",
        "English, German, Spanish, French, Chinese and Japanese."
      ]
    ]
  },
  footer: {
    tagline: "An open-source AI workspace, built for local models.",
    product: "Product",
    openSource: "Open source",
    legal: "Legal",
    license: "Apache 2.0 license",
    build: "Build from source",
    contact: "Contact",
    fine: "© 2026 Mokun · Open source under Apache 2.0"
  }
};
