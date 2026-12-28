// English copy of the landing page (the site is English only for now; copy/de.mjs keeps the
// header and footer words of the German legal pages). Facts in it are read from the code;
// README.md lists where each one comes from.
import { blogIsLive } from "../blog/posts.mjs";

const blog = blogIsLive();
const links = [
  ["#modes", "Product"],
  ["#tuned", "Local models"],
  ["#features", "Features"],
  ["#faq", "FAQ"],
  ["roadmap.html", "Roadmap"],
  ...(blog ? [["blog/", "Blog"]] : [])
];

export default {
  lang: "en",
  title: "Mokun — an open-source AI agent for local models",
  description:
    "Mokun is a free, open-source AI agent for chat, code, and design. It runs on the model in your LM Studio, Ollama, or llama.cpp, or on any frontier model like Claude, GPT, or Gemini. For macOS, Windows, and Linux, as an app and in the terminal.",
  ogDescription:
    "An open-source AI agent for chat, code, and design, built for the model on your machine: it finds LM Studio, Ollama, or llama.cpp automatically, and runs any frontier model like Claude, GPT, or Gemini too. Free, no account.",
  nav: {
    skip: "Skip to content",
    home: "Mokun home",
    label: "Main",
    links,
    otherLanguage: "Deutsch",
    theme: "Dark theme",
    menu: "Menu",
    download: "Download"
  },
  hero: {
    kicker: "Open source · Apache 2.0",
    // `{mark}` gets the hand-drawn stroke; `<br />` splits the lines.
    title: "An AI agent that {mark}<br />on your own machine.",
    mark: "fits",
    lede: "Chat, code, and design, powered by the model you already run in LM Studio, Ollama, or llama.cpp — or any frontier model: Claude, GPT, Gemini, and more.",
    download: "Download for free",
    github: "View on GitHub",
    terms: "Free · No account · macOS, Windows, and Linux",
    caption: "Real screenshots. All names, files, and numbers are fictional.",
    video:
      "A 39-second tour of Mokun: handing it a pile of work, chat, code, and design, and the local model servers it finds on your computer"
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
    ]
  },
  modes: {
    title: "One app. Three ways to work.",
    label: "Modes",
    tabs: [
      {
        id: "chat",
        icon: "chat-circle",
        name: "Chat",
        line: "Hand it a folder of PDFs, spreadsheets, or scans. Get back a Word doc, a spreadsheet, or a slide deck.",
        shot: "receipts",
        alt: "Mokun sorting 52 receipt files into five tax categories with counts and totals, and flagging the five files that need a human look"
      },
      {
        id: "code",
        icon: "code",
        name: "Code",
        line: "It edits your project, runs the build and tests in a sandbox, and verifies its work before calling a fix done.",
        shot: "code",
        alt: "Mokun’s answer to a checkout bug: the cause, the three changed files, the new code, and the two checks it ran"
      },
      {
        id: "design",
        icon: "palette",
        name: "Design",
        line: "Slides, landing pages, and dashboards take shape next to the chat. Point at anything to change it.",
        templates: [
          ["html-ppt-taste-editorial", "Editorial slides template"],
          ["finance-report", "Financial report template"],
          ["magazine-poster", "Magazine poster template"],
          ["invoice", "Invoice template"]
        ]
      }
    ]
  },
  terminal: {
    title: "Or stay in your terminal.",
    lede: "Type <code>mokun</code> in a project folder. It is the same agent with the same models and chats, and the app can have the project open at the same time.",
    shot: "terminal",
    alt: "Mokun in a terminal: it finds why vouchers are one cent off, edits two files, runs npm test, and explains the fix"
  },
  tuned: {
    title: "Tuned and tested on local models.",
    lede: "Mokun is built and tested with models like Qwen 3.6 and Gemma 4, so the model on your machine can use every tool, not just chat.",
    items: [
      [
        "hard-drives",
        "Finds your server",
        "LM Studio, Ollama, llama.cpp, vLLM, Splash, Jan, and KoboldCpp are detected automatically, along with the context length you actually loaded. oMLX and any other OpenAI-compatible server connect with a single URL."
      ],
      [
        "check-circle",
        "Reliable tool calls",
        "On a local server, every tool call follows a strict schema that your server enforces. If a model keeps producing broken tool calls, Mokun switches it to a stricter JSON format."
      ],
      [
        "gauge",
        "Sized to the model",
        "Smaller models get closer guidance and more checks; bigger ones get room to work. Sampling settings come straight from each model card."
      ]
    ]
  },
  features: {
    title: "Also built in.",
    big: {
      icon: "lightning",
      name: "Automations",
      text: "Run any job on a schedule, or whenever a file lands in a folder. A dry run shows you what it would change first.",
      shot: "automation",
      alt: "An automation called Monday orders, set for Mondays at 8:00 AM, with its instructions"
    },
    items: [
      ["folders", "Projects", "Keep instructions, files, and chats together in one place."],
      ["brain", "Memory", "It remembers what you ask it to — stored locally on your machine."],
      [
        "tree-structure",
        "Whiteboard",
        "Diagrams, flows, and sticky notes on a board you both edit."
      ],
      [
        "puzzle-piece",
        "Skills",
        "Skills in the Claude Code format (SKILL.md) work out of the box; plugins install from a GitHub link."
      ],
      ["plug", "Connectors", "77 built in, and any MCP server plugs straight in."],
      ["file-text", "Office files", "Reads and writes Word, Excel, PowerPoint, and PDF."],
      ["globe", "Browser", "A built-in browser it can read, click, and fill forms in."],
      ["microphone", "Voice", "Dictate, listen, or talk to it hands-free."],
      [
        "clock-counter-clockwise",
        "Checkpoints",
        "Every file change is a checkpoint: roll back one file, or jump back to any earlier message."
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
      [
        "extension",
        "Chrome extension",
        "The Mokun extension asking which tabs it can access",
        false
      ],
      ["phone-chat", "iPhone app", "The Mokun iPhone app with a drafted email", true]
    ]
  },
  open: {
    title: "Open source, Apache 2.0.",
    text: "The agent, the apps, and the extension are all on GitHub. For developers: <code>mokun exec</code> for scripts and CI, <code>mokun mcp</code> to hand it work from other agents, and support for your existing <code>AGENTS.md</code>, skills, and plugins.",
    repo: "Source on GitHub",
    // Who makes it, and why: the first question a Reddit thread asks.
    maker: [
      "I’m Nikias. I built Mokun for myself, and for anyone who’d rather own their AI than rent it.",
      "Local models deserve a harness as good as the ones built for cloud models: today’s best agent features, a real iPhone app, a browser it can drive, and an interface that’s a pleasure to use — all running on your own machine. No company, no investors, no tracking."
    ]
  },
  faq: {
    title: "Questions",
    items: [
      [
        "What is Mokun?",
        "Mokun is a free, open-source desktop app for macOS, Windows, and Linux with an AI agent for chat, code, and design. It is built to run on a local model from LM Studio, Ollama, llama.cpp, vLLM, oMLX, Splash, Jan, KoboldCpp, or any other OpenAI-compatible server, and it works with cloud models from OpenAI, Anthropic, Google, and many more. It reads and writes your files, Office documents, and code, runs commands in a sandbox, and runs jobs on a schedule."
      ],
      [
        "Can I use Claude, GPT, or Gemini?",
        "Yes — any frontier model from almost any provider. Bring your own API key for Anthropic, OpenAI, Google Gemini, OpenRouter, DeepSeek, Mistral, xAI, Groq, and about twenty more, or use OpenAI’s models through the ChatGPT plan you already pay for, without an API key. Any other OpenAI-compatible endpoint just needs its URL. You pick the model per chat, so local and cloud models can work side by side."
      ],
      [
        "What does my computer need?",
        "A Mac with Apple silicon on macOS 26, a PC running Windows 10 or 11, or a Linux machine on a recent distribution such as Ubuntu 24.04, Debian 12, or Fedora 40 — on x64 or ARM. You’ll need about 4 GB of free disk space: the app ships with its own small models for document search, reading scans, and speech. How much memory you need beyond that depends on the model you run; with a cloud model, any of these machines will do."
      ],
      [
        "Why Mokun instead of an established agent?",
        "Two reasons. It does more in one app: chat, code, and design, Office files, a browser, automations, memory, a whiteboard, and an iPhone app. And it is tuned for models on your own machine, not just big cloud ones: it finds your server, reads the context you actually loaded, holds tool calls to a strict schema, and gives smaller models closer guidance. LM Studio, Ollama, and llama.cpp stick to what they do best: serving the model."
      ],
      [
        "Can I use it in the terminal?",
        "Yes. <code>mokun</code> opens the coding agent in the current folder, <code>mokun -c</code> continues your last chat there, and <code>mokun -p</code> with a question answers once and exits. On Windows and Linux the command comes with the app; on a Mac you turn it on in Settings › General."
      ],
      [
        "Can it break things?",
        "It can edit and delete files — that is how it gets work done. Commands run in your operating system’s sandbox, every file change is a checkpoint you can roll back, and you choose whether it asks before editing. Still, keep backups or use version control: Mokun is provided as is, without warranty (Apache 2.0, sections 7 and 8)."
      ],
      [
        "Does it work offline?",
        "Yes, with a local model. Document search, reading scans, dictation, and read-aloud all run on small models that ship with the app."
      ],
      [
        "What does it cost?",
        "Nothing. Mokun is free and open source. A local model costs you electricity; a cloud model bills you for what you use."
      ]
    ]
  },
  get: {
    title: "Get Mokun.",
    lede: "Free on all your computers. No account, no sign-up.",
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
        needs: "Apple silicon · macOS 26 · Auto-updates",
        links: [["Download for Mac", "mac-dmg"]]
      },
      {
        id: "windows",
        icon: "windows",
        name: "Windows",
        needs: "Windows 10 or 11 · Auto-updates",
        links: [
          ["Download for x64", "win-x64"],
          ["ARM", "win-arm64"]
        ]
      },
      {
        id: "linux",
        icon: "linux-logo",
        name: "Linux",
        needs: "Debian, Ubuntu (.deb) or Fedora (.rpm)",
        packages: true,
        links: [
          [".deb · x64", "deb-x64"],
          [".rpm · x64", "rpm-x64"],
          [".deb · ARM", "deb-arm64"],
          [".rpm · ARM", "rpm-arm64"]
        ]
      }
    ],
    extension: {
      icon: "google-chrome-logo",
      text: "Let Mokun work in your own Chrome, Edge, or Brave tabs, signed in as you.",
      link: "Add to Chrome"
    },
    later: {
      icon: "app-store-logo",
      text: "The iPhone app is on its way."
    },
    all: "All releases",
    source:
      'Prefer to build it yourself? <a href="{repo}">The source and build steps are on GitHub.</a>'
  },
  notFound: {
    title: "Page not found — Mokun",
    heading: "This page isn’t here.",
    text: "The link may be out of date, or the page has moved.",
    home: "Back to the homepage",
    download: "Download Mokun"
  },
  footer: {
    tagline: "An open-source AI agent, built for local models.",
    product: "Product",
    // The header's links, then the release notes (part of the blog) and the downloads.
    links: [
      ...links,
      ...(blog ? [["blog/releases.html", "Release notes"]] : []),
      ["#download", "Download"]
    ],
    openSource: "Open source",
    legal: "Legal",
    license: "Apache 2.0 license",
    build: "Build from source",
    contact: "Contact",
    fine: "© 2026 Mokun · Open source under Apache 2.0 · Logos are trademarks of their owners."
  }
};
