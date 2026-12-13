/** Work apps: projects, docs, CRM, content, forms, meetings, payments and finance. Listed first in the catalog (`connector-catalog-specs.ts`). */

import type { RemoteSpec } from "./connector-catalog-specs.js";

export const WORK_CONNECTORS: readonly RemoteSpec[] = [
  {
    id: "linear",
    name: "linear",
    title: "Linear",
    subtitle: "Issues, projects, and cycles",
    vendor: "Linear",
    url: "https://mcp.linear.app/mcp",
    systemImage: "line.3.horizontal.decrease.circle",
    docsUrl: "https://linear.app/docs/mcp"
  },
  {
    id: "notion",
    name: "notion",
    title: "Notion",
    subtitle: "Pages and databases",
    vendor: "Notion",
    url: "https://mcp.notion.com/mcp",
    systemImage: "doc.richtext",
    docsUrl: "https://developers.notion.com/docs/mcp"
  },
  {
    id: "atlassian",
    name: "atlassian",
    title: "Atlassian",
    subtitle: "Jira, Confluence, and Bitbucket",
    vendor: "Atlassian",
    url: "https://mcp.atlassian.com/v2/mcp",
    systemImage: "ticket",
    docsUrl: "https://www.atlassian.com/platform/remote-mcp-server"
  },
  {
    id: "stripe",
    name: "stripe",
    title: "Stripe",
    subtitle: "Customers, invoices, and payments",
    vendor: "Stripe",
    url: "https://mcp.stripe.com",
    systemImage: "creditcard",
    docsUrl: "https://docs.stripe.com/mcp"
  },
  {
    id: "square",
    name: "square",
    title: "Square",
    subtitle: "Payments, catalog, and orders",
    vendor: "Square",
    url: "https://mcp.squareup.com/mcp",
    systemImage: "square",
    docsUrl: "https://developer.squareup.com/docs/mcp"
  },
  {
    id: "canva",
    name: "canva",
    title: "Canva",
    subtitle: "Designs, assets, and brand kits",
    vendor: "Canva",
    url: "https://mcp.canva.com/mcp",
    systemImage: "paintbrush.pointed",
    docsUrl: "https://www.canva.dev/docs/mcp/"
  },
  {
    id: "miro",
    name: "miro",
    title: "Miro",
    subtitle: "Boards and collaboration",
    vendor: "Miro",
    url: "https://mcp.miro.com/mcp",
    systemImage: "rectangle.3.group",
    docsUrl: "https://developers.miro.com/docs/miro-mcp"
  },
  {
    id: "clickup",
    name: "clickup",
    title: "ClickUp",
    subtitle: "Tasks, docs, and spaces",
    vendor: "ClickUp",
    url: "https://mcp.clickup.com/mcp",
    systemImage: "checklist",
    docsUrl: "https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server"
  },
  {
    id: "todoist",
    name: "todoist",
    title: "Todoist",
    subtitle: "Tasks and projects",
    vendor: "Todoist",
    url: "https://ai.todoist.net/mcp",
    systemImage: "checklist",
    docsUrl: "https://www.todoist.com/help/articles/use-the-todoist-mcp-server"
  },
  {
    id: "airtable",
    name: "airtable",
    title: "Airtable",
    subtitle: "Bases, tables, and records",
    vendor: "Airtable",
    url: "https://mcp.airtable.com/mcp",
    systemImage: "tablecells",
    docsUrl: "https://support.airtable.com/docs/using-the-airtable-mcp-server"
  },
  {
    id: "paypal",
    name: "paypal",
    title: "PayPal",
    subtitle: "Commerce and payment data",
    vendor: "PayPal",
    url: "https://mcp.paypal.com/mcp",
    systemImage: "dollarsign.circle",
    docsUrl: "https://developer.paypal.com/tools/mcp-server/"
  },
  {
    id: "monday",
    name: "monday",
    title: "monday.com",
    subtitle: "Boards, items, and updates",
    vendor: "monday.com",
    url: "https://mcp.monday.com/mcp",
    systemImage: "calendar.badge.clock",
    docsUrl: "https://developer.monday.com/api-reference/docs/integrate-with-monday-mcp"
  },
  {
    id: "intercom",
    name: "intercom",
    title: "Intercom",
    subtitle: "Conversations and contacts",
    vendor: "Intercom",
    url: "https://mcp.intercom.com/mcp",
    systemImage: "bubble.left.and.bubble.right",
    docsUrl: "https://developers.intercom.com/docs/guides/mcp"
  },
  {
    id: "webflow",
    name: "webflow",
    title: "Webflow",
    subtitle: "CMS items and site structure",
    vendor: "Webflow",
    url: "https://mcp.webflow.com/mcp",
    systemImage: "globe",
    docsUrl: "https://developers.webflow.com/mcp"
  },
  {
    id: "wix",
    name: "wix",
    title: "Wix",
    subtitle: "Sites and business data",
    vendor: "Wix",
    url: "https://mcp.wix.com/mcp",
    systemImage: "globe",
    docsUrl: "https://dev.wix.com/docs/api-reference/articles/wix-mcp/about-the-wix-mcp"
  },
  {
    id: "dropbox",
    name: "dropbox",
    title: "Dropbox",
    subtitle: "Files, folders, and sharing",
    vendor: "Dropbox",
    url: "https://mcp.dropbox.com/mcp",
    systemImage: "folder",
    docsUrl: "https://help.dropbox.com/integrations/set-up-MCP-server"
  },
  {
    id: "egnyte",
    name: "egnyte",
    title: "Egnyte",
    subtitle: "Enterprise files and search",
    vendor: "Egnyte",
    url: "https://mcp-server.egnyte.com/mcp",
    systemImage: "folder.badge.gearshape",
    docsUrl: "https://developers.egnyte.com/docs/Readme_MCP_Server"
  },
  {
    id: "zapier",
    name: "zapier",
    title: "Zapier",
    subtitle: "Zaps and app actions",
    vendor: "Zapier",
    url: "https://mcp.zapier.com/api/mcp/mcp",
    systemImage: "bolt",
    docsUrl: "https://docs.zapier.com/mcp"
  },
  {
    id: "mixpanel",
    name: "mixpanel",
    title: "Mixpanel",
    subtitle: "Product analytics events",
    vendor: "Mixpanel",
    url: "https://mcp.mixpanel.com/mcp",
    systemImage: "chart.bar",
    docsUrl: "https://docs.mixpanel.com/docs/features/mcp"
  },
  {
    id: "cloudinary",
    name: "cloudinary",
    title: "Cloudinary",
    subtitle: "Assets, media, and transformations",
    vendor: "Cloudinary",
    url: "https://asset-management.mcp.cloudinary.com/mcp",
    systemImage: "photo",
    docsUrl: "https://cloudinary.com/documentation/cloudinary_llm_mcp"
  },
  {
    id: "calcom",
    name: "calcom",
    title: "Cal.com",
    subtitle: "Bookings and availability",
    vendor: "Cal.com",
    url: "https://mcp.cal.com/mcp",
    systemImage: "calendar",
    docsUrl: "https://cal.com/docs/mcp-server"
  },
  {
    id: "amplitude",
    name: "amplitude",
    title: "Amplitude",
    subtitle: "Charts, dashboards, and experiments",
    vendor: "Amplitude",
    url: "https://mcp.amplitude.com/mcp",
    systemImage: "chart.line.uptrend.xyaxis",
    docsUrl: "https://amplitude.com/docs/amplitude-ai/amplitude-mcp"
  },
  {
    id: "sanity",
    name: "sanity",
    title: "Sanity",
    subtitle: "Content, schemas, and datasets",
    vendor: "Sanity",
    url: "https://mcp.sanity.io",
    systemImage: "doc.richtext",
    docsUrl: "https://www.sanity.io/docs/ai/mcp-server"
  },
  {
    id: "contentful",
    name: "contentful",
    title: "Contentful",
    subtitle: "Entries, assets, and content types",
    vendor: "Contentful",
    url: "https://mcp.contentful.com/mcp",
    systemImage: "doc.richtext",
    docsUrl: "https://www.contentful.com/developers/docs/tools/mcp-server/"
  },
  {
    id: "coda",
    name: "coda",
    title: "Coda",
    subtitle: "Docs, pages, and tables",
    vendor: "Coda",
    url: "https://coda.io/apis/mcp",
    systemImage: "doc.text",
    docsUrl: "https://help.coda.io/hc/en-us/articles/44722661982989-Connect-to-the-Coda-MCP"
  },
  {
    id: "trello",
    name: "trello",
    title: "Trello",
    subtitle: "Boards, lists, and cards",
    vendor: "Atlassian",
    url: "https://mcp.trello.com/v1",
    systemImage: "rectangle.3.group",
    docsUrl:
      "https://support.atlassian.com/trello/docs/connect-trello-to-ai-assistants-with-trello-mcp/"
  },
  {
    id: "basecamp",
    name: "basecamp",
    title: "Basecamp",
    subtitle: "Projects, to-dos, and messages",
    vendor: "37signals",
    url: "https://mcp.basecamp.com/mcp",
    systemImage: "checklist",
    docsUrl: "https://basecamp.com/ai"
  },
  {
    id: "shortcut",
    name: "shortcut",
    title: "Shortcut",
    subtitle: "Stories, epics, and iterations",
    vendor: "Shortcut",
    url: "https://mcp.shortcut.com/mcp",
    systemImage: "checklist",
    docsUrl: "https://www.shortcut.com/help/integrations/mcp-server/"
  },
  {
    id: "lucid",
    name: "lucid",
    title: "Lucid",
    subtitle: "Diagrams and documents",
    vendor: "Lucid Software",
    url: "https://mcp.lucid.app/mcp",
    systemImage: "rectangle.connected.to.line.below",
    docsUrl:
      "https://help.lucid.co/hc/en-us/articles/42578801807508-Integrate-Lucid-with-AI-tools-using-the-Lucid-MCP-server"
  },
  {
    id: "typeform",
    name: "typeform",
    title: "Typeform",
    subtitle: "Forms, responses, and contacts",
    vendor: "Typeform",
    url: "https://api.typeform.com/mcp",
    systemImage: "list.bullet.rectangle",
    docsUrl: "https://www.typeform.com/developers/mcp/"
  },
  {
    id: "jotform",
    name: "jotform",
    title: "Jotform",
    subtitle: "Forms and submissions",
    vendor: "Jotform",
    url: "https://mcp.jotform.com",
    systemImage: "list.bullet.rectangle",
    docsUrl: "https://www.jotform.com/developers/mcp/"
  },
  {
    id: "attio",
    name: "attio",
    title: "Attio",
    subtitle: "CRM records, notes, and tasks",
    vendor: "Attio",
    url: "https://mcp.attio.com/mcp",
    systemImage: "person.crop.square",
    docsUrl: "https://docs.attio.com/mcp/overview"
  },
  {
    id: "pipedrive",
    name: "pipedrive",
    title: "Pipedrive",
    subtitle: "Deals, contacts, and activities",
    vendor: "Pipedrive",
    url: "https://mcp.pipedrive.ai/mcp",
    systemImage: "person.crop.square",
    docsUrl: "https://www.pipedrive.com/en/features/mcp-server"
  },
  {
    id: "klaviyo",
    name: "klaviyo",
    title: "Klaviyo",
    subtitle: "Campaigns, flows, and profiles",
    vendor: "Klaviyo",
    url: "https://mcp.klaviyo.com/mcp",
    systemImage: "envelope",
    docsUrl: "https://developers.klaviyo.com/en/docs/connect_to_the_klaviyo_mcp_server"
  },
  {
    id: "granola",
    name: "granola",
    title: "Granola",
    subtitle: "Meeting notes and transcripts",
    vendor: "Granola",
    url: "https://mcp.granola.ai/mcp",
    systemImage: "note.text",
    docsUrl: "https://docs.granola.ai/help-center/sharing/integrations/mcp"
  },
  {
    id: "fireflies",
    name: "fireflies",
    title: "Fireflies",
    subtitle: "Meeting transcripts and summaries",
    vendor: "Fireflies.ai",
    url: "https://api.fireflies.ai/mcp",
    systemImage: "waveform",
    docsUrl: "https://docs.fireflies.ai/getting-started/mcp-configuration"
  },
  {
    id: "ramp",
    name: "ramp",
    title: "Ramp",
    subtitle: "Spend, cards, and expenses",
    vendor: "Ramp",
    url: "https://mcp.ramp.com/mcp",
    systemImage: "creditcard",
    docsUrl: "https://support.ramp.com/ramp-mcp"
  },
  {
    id: "mercury",
    name: "mercury",
    title: "Mercury",
    subtitle: "Accounts, transactions, and cards",
    vendor: "Mercury",
    url: "https://mcp.mercury.com/mcp",
    systemImage: "building.columns",
    docsUrl: "https://docs.mercury.com/docs/connecting-mercury-mcp"
  },
  {
    id: "plaid",
    name: "plaid",
    title: "Plaid",
    subtitle: "Integration diagnostics and usage",
    vendor: "Plaid",
    url: "https://api.dashboard.plaid.com/mcp/",
    systemImage: "building.columns",
    docsUrl: "https://plaid.com/docs/resources/mcp/"
  },
  {
    id: "make",
    name: "make",
    title: "Make",
    subtitle: "Scenarios and automations",
    vendor: "Make",
    url: "https://mcp.make.com",
    systemImage: "bolt",
    docsUrl: "https://developers.make.com/mcp-server"
  },
  {
    id: "pipedream",
    name: "pipedream",
    title: "Pipedream",
    subtitle: "Actions across thousands of apps",
    vendor: "Pipedream",
    url: "https://mcp.pipedream.net/v2",
    systemImage: "bolt",
    docsUrl: "https://pipedream.com/docs/connect/mcp/users"
  }
];
