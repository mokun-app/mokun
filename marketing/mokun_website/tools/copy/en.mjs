// English copy of the landing page (the site is English only for now; copy/de.mjs keeps the
// header and footer words of the German legal pages). Facts in it are read from the code;
// README.md lists where each one comes from, and the cache demo's numbers are explained in
// `cache.assume`.
export default {
  lang: "en",
  title: "Mokun — an open-source AI agent for local models",
  description:
    "Mokun is a free, open-source AI agent for chat, code and design that runs on the model in your LM Studio, Ollama or llama.cpp, keeps its cache warm and works with cloud models too. For macOS, Windows and Linux.",
  ogDescription:
    "An open-source AI agent for chat, code and design that fits the model on your machine: it finds LM Studio, Ollama or llama.cpp and keeps the cache warm across turns. Free, no account.",
  nav: {
    skip: "Skip to content",
    home: "Mokun home",
    label: "Main",
    links: [
      ["#modes", "Product"],
      ["#cache", "Local models"],
      ["#features", "Features"],
      ["#faq", "FAQ"]
    ],
    otherLanguage: "Deutsch",
    theme: "Dark theme",
    download: "Download"
  },
  hero: {
    kicker: "Designed for your own machine",
    // `{mark}` gets the hand-drawn stroke; `<br />` splits the lines.
    title: "An AI agent that {mark}<br />on your own machine.",
    mark: "fits",
    lede: "Chat, code and design, powered by the model you already run in LM Studio, Ollama or llama.cpp. Cloud models work too.",
    download: "Download for free",
    github: "View on GitHub",
    terms: "Free and open source · No account · macOS, Windows and Linux",
    caption: "The real app. The people, files and numbers in it are made up.",
    video:
      "A 39-second tour of Mokun: handing it a pile of work, chat, code and design, and the local model servers it finds on the computer"
  },
  works: {
    label: "Works with",
    // Local servers first; `icon` is a file in assets/img/providers/, or none.
    items: [
      ["LM Studio", "lmstudio"],
      ["Ollama", "ollama"],
      ["llama.cpp", "llamacpp"],
      ["vLLM"],
      ["oMLX"],
      ["Splash"],
      ["Jan"],
      ["KoboldCpp"],
      ["ChatGPT", "chatgpt"],
      ["Anthropic", "anthropic"],
      ["OpenAI", "openai"],
      ["Gemini", "gemini"],
      ["OpenRouter", "openrouter"],
      ["DeepSeek", "deepseek"],
      ["Mistral", "mistral"],
      ["xAI", "xai"],
      ["Groq", "groq"],
      ["Moonshot", "moonshot"],
      ["Z.AI", "zai"],
      ["MiniMax", "minimax"],
      ["Together", "together"],
      ["Fireworks", "fireworks"],
      ["Cerebras", "cerebras"],
      ["Azure", "azure"]
    ],
    fine: "Logos are trademarks of their owners."
  },
  modes: {
    title: "One app. Three ways to work.",
    label: "Modes",
    tabs: [
      {
        id: "chat",
        icon: "chat-circle",
        name: "Chat",
        line: "Hand it a folder of PDFs, spreadsheets or scans. Get back a Word file, a sheet or a deck.",
        shot: "receipts",
        alt: "Mokun sorting 52 receipt files into five tax categories with counts and totals, and naming the five files that need a person"
      },
      {
        id: "code",
        icon: "code",
        name: "Code",
        line: "It edits your project, runs the build and the tests in a sandbox, and only calls a fix done once they pass.",
        shot: "code",
        alt: "Mokun’s answer to a checkout bug: the cause, the three changed files, the new code and the two checks it ran"
      },
      {
        id: "design",
        icon: "palette",
        name: "Design",
        line: "Slides, landing pages and dashboards take shape next to the chat. Point at something to change it.",
        templates: [
          ["html-ppt-taste-editorial", "Editorial slides template"],
          ["finance-report", "Financial report template"],
          ["magazine-poster", "Magazine poster template"],
          ["meeting-notes", "Meeting notes template"],
          ["invoice", "Invoice template"],
          ["mobile-app", "Phone screen template"]
        ]
      }
    ]
  },
  cache: {
    title: "Your model only reads what’s new.",
    text: [
      "Before a model can answer, it has to read the whole conversation. Your server can skip everything it has already read, but only if the conversation starts exactly the same way as last time. Change a single character near the top, and it reads the lot again.",
      "Mokun keeps that start identical, turn after turn. So each reply costs seconds instead of minutes."
    ],
    turn: "Turn",
    tokens: "tokens of conversation",
    cold: "If the start changes",
    warm: "With Mokun",
    each: "this turn",
    total: "waiting so far",
    slider: "Turn of the session",
    assume:
      "An example coding session that starts at 8,000 tokens and grows by 1,200 per turn, at 680 tokens a second of prompt processing — what we measured for Qwen3.6-35B-A3B (Q8_0) in llama.cpp on an M4 Pro with 64 GB. Processing slows down as the context grows, so the real gap is wider."
  },
  tuned: {
    title: "Tuned and tested on local models.",
    lede: "Mokun is built and tested with models like Qwen 3.6 and Gemma 4, so the model on your machine can use every tool, not just chat.",
    items: [
      [
        "hard-drives",
        "Finds your server",
        "LM Studio, Ollama, llama.cpp, vLLM, Splash, Jan and KoboldCpp are picked up automatically, along with the context length you actually loaded. oMLX and any other OpenAI-compatible server connect with one address."
      ],
      [
        "check-circle",
        "Tool calls that hold",
        "On a local server, every tool call follows a strict schema that your server enforces. If a model keeps fumbling, Mokun moves it to an even stricter format."
      ],
      [
        "gauge",
        "Sized to the model",
        "Smaller models get closer guidance and more checks; bigger ones get room to work. Sampling settings come straight from each model’s card."
      ]
    ]
  },
  features: {
    title: "Everything else you’d want.",
    big: {
      icon: "lightning",
      name: "Automations",
      text: "Run any job on a schedule, or whenever a file lands in a folder. A dry run shows you what it would change first.",
      shot: "automation",
      alt: "An automation called Monday orders, set for Mondays at 8:00 AM, with its instructions"
    },
    items: [
      ["folders", "Projects", "Instructions, files and chats for one job, kept together."],
      ["brain", "Memory", "It remembers what you ask it to — on your disk."],
      [
        "tree-structure",
        "Whiteboard",
        "Diagrams, flows and sticky notes on a board you both edit."
      ],
      [
        "puzzle-piece",
        "Skills",
        "Claude Code skills and plugins work as they are. Add more from a GitHub link."
      ],
      ["plug", "Connectors", "77 built in, and any MCP server plugs straight in."],
      ["file-text", "Office files", "Reads and writes Word, Excel, PowerPoint and PDF."],
      ["globe", "Browser", "Its own browser, plus your Chrome tabs through the extension."],
      ["microphone", "Voice", "Dictate, listen, or talk to it hands-free."],
      [
        "clock-counter-clockwise",
        "Checkpoints",
        "Every change can be undone, down to a single file."
      ]
    ]
  },
  yours: {
    title: "No account. No tracking. With a local model, nothing ever has to leave your machine.",
    text: "Commands run in your operating system’s sandbox, and API keys stay in your keychain."
  },
  ways: {
    title: "On your desk, in your browser, on your phone.",
    soon: "Coming soon",
    items: [
      [
        "quotes",
        "macOS · Windows · Linux",
        "Mokun comparing three laptop quotes on the desktop",
        false
      ],
      ["extension", "Chrome extension", "The Mokun extension asking which tabs it may use", true],
      ["phone-chat", "iPhone app", "The Mokun iPhone app with a drafted email", true]
    ]
  },
  open: {
    title: "Open source, Apache 2.0.",
    text: "The agent, the apps and the extension are all on GitHub. Developers get a harness too: <code>mokun exec</code> for scripts and CI, <code>mokun mcp</code> for other agents, and your <code>AGENTS.md</code>, skills and plugins, as they are.",
    repo: "Source on GitHub"
  },
  faq: {
    title: "Questions",
    items: [
      [
        "What is Mokun?",
        "Mokun is a free, open-source desktop app for macOS, Windows and Linux with an AI agent for chat, code and design. It is built to run on a local model from LM Studio, Ollama, llama.cpp, vLLM, oMLX, Splash, Jan, KoboldCpp or any other OpenAI-compatible server, and it works with cloud models from OpenAI, Anthropic, Google and many more. It reads and writes your files, Office documents and code, runs commands in a sandbox, and repeats jobs on a schedule."
      ],
      [
        "What does my computer need?",
        "A Mac with Apple silicon on macOS 26, a PC with Windows 10 or 11, or a Linux PC with a recent distribution such as Ubuntu 24.04, Debian 12 or Fedora 40 — on x64 or ARM. Leave about 4 GB of disk space: the app brings its own small models for document search, reading scans and speech. How much memory you need beyond that depends on the model you run; with a cloud model, any of these machines will do."
      ],
      [
        "Why not just use the chat in LM Studio or Open WebUI?",
        "Keep them: Mokun uses them as its server. What it adds is everything real work needs — your folders, a sandboxed shell, Office files, a browser, schedules, and a check before anything is called done."
      ],
      [
        "Does it work offline?",
        "Yes, with a local model. Document search, reading scans, dictation and read-aloud all run on small models that ship with the app."
      ],
      [
        "What does it cost?",
        "Nothing. Mokun is free and open source. A local model costs you electricity; a cloud model bills you for what you use."
      ]
    ]
  },
  get: {
    title: "Get Mokun.",
    lede: "Free for every computer you own. No account, no sign-up.",
    here: "This computer",
    soon: "Coming soon",
    phone: {
      text: "On your phone? Mokun runs on your computer.",
      share: "Send yourself the link",
      subject: "Mokun, for my computer"
    },

    // `asset` names a pattern in v2.js that picks the file from the latest GitHub release.
    desktop: [
      {
        id: "mac",
        icon: "apple-logo",
        name: "macOS",
        needs: "Apple silicon · macOS 26",
        links: [["Download for Mac", "mac-dmg"]]
      },
      {
        id: "windows",
        icon: "windows",
        name: "Windows",
        needs: "Installer that keeps itself up to date",
        links: [
          ["Download for x64", "win-x64"],
          ["ARM", "win-arm64"]
        ]
      },
      {
        id: "linux",
        icon: "linux-logo",
        name: "Linux",
        needs: "x64 or ARM",
        links: [
          ["Download .deb", "deb-x64"],
          [".rpm", "rpm-x64"],
          [".deb ARM", "deb-arm64"],
          [".rpm ARM", "rpm-arm64"]
        ]
      }
    ],
    later: [
      {
        id: "chrome",
        icon: "google-chrome-logo",
        name: "Chrome extension",
        needs: "For Chrome, Edge and Brave"
      },
      {
        id: "iphone",
        icon: "app-store-logo",
        name: "iPhone app",
        needs: "iOS 26, paired with your computer"
      }
    ],
    all: "All releases",
    source:
      'Prefer to build it yourself? <a href="{repo}">The source and build steps are on GitHub.</a>'
  },
  notFound: {
    title: "Page not found — Mokun",
    heading: "This page isn’t here.",
    text: "The link may be out of date, or the page has moved.",
    home: "Back to the front page",
    download: "Download Mokun"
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
