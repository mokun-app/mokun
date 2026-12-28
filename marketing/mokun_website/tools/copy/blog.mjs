// Words of the blog index, the post pages and the release notes page (build-blog.mjs).
// The posts themselves are Markdown files in tools/blog/posts/.

export default {
  index: {
    title: "Blog — Mokun",
    heading: "Blog",
    description:
      "How Mokun makes local models hold up as an agent: prompt caching, small-model tool calls, privacy, and the design behind them.",
    lede: "Notes on building an AI agent for models that run on your own machine."
  },
  post: {
    back: "All posts",
    draft: "Draft · not listed",
    minutes: (n) => `${n} min read`,
    endTitle: "Try it on your own model",
    endText:
      "Mokun is free and open source. It finds LM Studio, Ollama, and llama.cpp automatically.",
    endLink: "Download Mokun",
    source: "Read the code"
  },
  releases: {
    title: "Release notes — Mokun",
    heading: "Release notes",
    description: "What changed in each version of Mokun, newest first.",
    latest: (version) => `Latest: ${version}`,
    download: "Downloads for this version"
  },
  feed: {
    title: "Mokun blog",
    subtitle: "Notes on building an AI agent for models that run on your own machine.",
    label: "Feed"
  }
};
