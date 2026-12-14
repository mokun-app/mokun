// Copy of the v2 landing page (one idea per screen, English only while it is a draft beside the
// main page). Facts are read from the code like en.mjs; the cache demo's numbers are explained
// in `cache.assume` and README.md.
export default {
  lang: "en",
  title: "Mokun — an AI agent that fits on your own machine",
  description:
    "Mokun is a free, open-source agent for chat, code and design on the model in your LM Studio, Ollama or llama.cpp. It keeps your server's cache warm across turns and sizes itself to the model. Cloud models work too.",
  nav: {
    links: [
      ["#cache", "The cache"],
      ["#work", "What it does"],
      ["#sizes", "Sized to the model"],
      ["#faq", "Questions"]
    ]
  },
  hero: {
    kicker: "Open source · for local models",
    title: "An AI agent that {mark} on your own machine.",
    mark: "fits",
    lede: "Chat, code and design on the model in your LM Studio, Ollama or llama.cpp. Cloud models work too.",
    download: "Download free",
    terms: "No account · Apache 2.0 · macOS, Windows, Linux"
  },
  why: "Every turn, an agent sends your model the whole conversation again. On a cloud GPU that is cheap. On <em>yours</em>, it is the wait.",
  cache: {
    title: "Mokun keeps your cache warm.",
    lede: "The start of every request stays the same, byte for byte, so your server only reads what is new. A test in Mokun’s CI fails the build if anything breaks that.",
    turn: "Turn",
    tokens: "tokens in the conversation",
    cold: "When the start of the request changes",
    warm: "With Mokun",
    each: "this turn",
    total: "waited so far",
    slider: "Turn of the session",
    assume:
      "An example coding session: it starts at 8,000 tokens and grows by 1,200 a turn. Prefill at 680 tokens a second, measured with Qwen3.6-35B-A3B (Q8_0) in llama.cpp on an M4 Pro with 64 GB. Prefill gets slower as the context grows, so the real gap is wider."
  },
  work: {
    title: "Hand it the work, get a file back.",
    scenes: [
      {
        id: "chat",
        icon: "chat-circle",
        name: "Chat",
        title: "Hand it the folder.",
        text: "It reads PDFs, Office files, scans and web pages, and writes Word, Excel, PowerPoint and PDF.",
        shot: "receipts",
        alt: "Mokun sorting 52 receipt files into five tax categories with counts and totals, and naming the five files that need a person"
      },
      {
        id: "code",
        icon: "code",
        name: "Code",
        title: "Done means the tests passed.",
        text: "It edits your project, runs the build and the tests in a sandbox, and calls a fix done only when they pass. Every change can be rewound.",
        shot: "code",
        alt: "Mokun’s answer to a checkout bug: the cause, the three changed files, the new code and the two checks it ran"
      },
      {
        id: "design",
        icon: "palette",
        name: "Design",
        title: "Slides you can point at.",
        text: "Decks, pages and dashboards beside the chat, from 147 templates or your own design system. Export to PowerPoint or PDF.",
        templates: [
          ["html-ppt-taste-editorial", "Editorial slides template"],
          ["finance-report", "Financial report template"],
          ["magazine-poster", "Magazine poster template"]
        ],
        caption: "Templates from the open-source OpenDesign project."
      }
    ],
    more: "Automations run any of it on a schedule, or when a file lands in a folder."
  },
  sizes: {
    title: "Same agent, sized to the model.",
    lede: "Mokun tells a small local model from a big one and from a cloud model, and changes how it works with each.",
    columns: ["Small local model", "Big local model", "Cloud model"],
    rows: [
      ["Guidance", "Close: it corrects slips and steps in when they repeat", "Light", "Light"],
      [
        "Tool calls",
        "Strict schemas your server holds to with a grammar",
        "Strict schemas your server holds to with a grammar",
        "The provider’s own"
      ],
      [
        "Conversation in each request",
        "The last 30 messages, so the window doesn’t overflow",
        "As much as the window holds",
        "As much as the window holds"
      ]
    ],
    fine: "Small means up to 14B, or 14B active for a mixture of experts. Known models come from Mokun’s model catalog, others are read from their name, and you can set it per model.",
    finds:
      "It finds LM Studio, Ollama, llama.cpp, vLLM, Jan, KoboldCpp, GPT4All and text-generation-webui by itself and reads the context you actually loaded. Or use a key for any of 27 provider types, any OpenAI-compatible server, or your ChatGPT plan."
  },
  yours: {
    title: "No account. No analytics. With a local model, nothing has to leave your machine.",
    text: "Commands run in the operating system’s sandbox. Keys stay in your keychain."
  },
  ways: {
    title: "On your desk, in your browser, on your phone.",
    items: [
      ["quotes", "macOS · Windows · Linux", "Mokun comparing three laptop quotes on the desktop"],
      ["extension", "Chrome · Edge · Brave", "The Mokun extension asking which tabs it may use"],
      ["phone", "iPhone, paired with your computer", "The Mokun iPhone app with a drafted email"]
    ]
  },
  open: {
    title: "Open source, Apache 2.0.",
    text: "The agent, the apps and the extension are on GitHub. It is also a harness: <code>mokun exec</code> for scripts and CI, <code>mokun mcp</code> for other agents, and your <code>AGENTS.md</code>, skills and Claude Code plugins as they are.",
    repo: "Source on GitHub"
  },
  faq: {
    title: "Questions",
    items: [
      [
        "What hardware do I need?",
        "Models up to 14B fit on a 16 GB machine and handle chat, documents and small edits. Agent work across a codebase holds up from a 30B-class model such as Qwen3.6-35B-A3B, which wants about 32 GB of memory or VRAM at a 4- or 5-bit quant, plus room for context. A small model still makes mistakes; in Code, Mokun calls a fix done only when the build and tests pass."
      ],
      [
        "Why not just the chat in LM Studio or Open WebUI?",
        "Those run the model, and Mokun uses them as its server. It adds what a job needs: your folders, a sandboxed shell, Office files, a browser, schedules, and checks before done."
      ],
      [
        "Does it work offline?",
        "Yes, with a local model. Document search, reading scans, dictation and read-aloud use small models that come with the app. Web search and connectors stay off until you switch them on."
      ],
      [
        "What does it cost?",
        "Nothing. A model on your machine costs the power it draws; a cloud model bills you for what you use."
      ]
    ]
  },
  bar: { name: "Mokun", note: "Free and open source", download: "Download" }
};
