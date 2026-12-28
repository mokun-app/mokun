// Words of the roadmap page (roadmap.html, rendered by tools/roadmap-page.mjs, written by
// build-pages.mjs). Plans only: once something ships it leaves this list and the release notes
// tell it.

export default {
  title: "Roadmap — Mokun",
  heading: "Roadmap",
  description:
    "What is in progress for Mokun and what is planned next: the Android app, automations with triggers, A2A, computer use, and more.",
  lede: "What I'm building next. These are plans, not promises: the order can change, and so can the plans.",
  groups: [
    {
      heading: "In progress",
      items: [
        {
          title: "Android app",
          text: "The companion for Android phones, with the same features as the iPhone app. An early version is already built; next up is testing it on real devices."
        }
      ]
    },
    {
      heading: "Planned",
      items: [
        {
          title: "Automations with triggers",
          text: "Start an automation from outside: a webhook, a new GitHub issue or pull request, a Slack message, an email, or a calendar event. One run can hand its result to the next, and watchers check something on a schedule and only speak up when it changes."
        },
        {
          title: "Push notifications, everywhere",
          text: "Get notified on your phone when a run needs you, and connect to your computer from anywhere."
        },
        {
          title: "Computer use",
          text: "Mokun works in your other desktop apps, not just the browser, with permissions you set per app."
        },
        {
          title: "A2A",
          text: "Other agents can hand work to Mokun over the open Agent2Agent protocol, and Mokun can hand work to them."
        },
        {
          title: "In your editor and in CI",
          text: "Use Mokun from your code editor over the Agent Client Protocol, and in your pipeline as a GitHub Action."
        },
        {
          title: "Always on, on your own server",
          text: "Run Mokun's engine on your own server or NAS, so automations keep going while your laptop is closed. Self-hosted first, and never required."
        },
        {
          title: "Menu bar and system tray",
          text: "See waiting runs and ask a quick question from the menu bar on macOS or the system tray on Windows and Linux, without opening the main window."
        },
        {
          title: "A built-in model runner",
          text: "Download, load, and switch local models inside Mokun, for when you don't want a separate server app."
        },
        {
          title: "KV cache on disk",
          text: "Long chats on a local model pick up where they left off after a restart, without reading the whole conversation again."
        }
      ]
    }
  ],
  end: {
    title: "Missing something?",
    text: "Tell me what you'd like Mokun to do. An issue on GitHub is the best way.",
    link: "Open an issue",
    releases: "What already shipped"
  }
};
