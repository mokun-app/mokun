/** Business apps: forms, CRM, meeting notes, finance and automation. Listed after the work apps (`connector-catalog-specs.ts`). */

import type { RemoteSpec } from "./connector-catalog-specs.js";

export const BUSINESS_CONNECTORS: readonly RemoteSpec[] = [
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
