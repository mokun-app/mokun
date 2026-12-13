/** Image and video generation services, each the vendor's own hosted MCP server. Listed after the developer services (`connector-catalog-specs.ts`). */

import type { RemoteSpec } from "./connector-catalog-specs.js";

export const CREATIVE_CONNECTORS: readonly RemoteSpec[] = [
  {
    id: "higgsfield",
    name: "higgsfield",
    title: "Higgsfield",
    subtitle: "Image and video generation",
    vendor: "Higgsfield",
    url: "https://mcp.higgsfield.ai/mcp",
    systemImage: "photo.on.rectangle",
    docsUrl: "https://higgsfield.ai/creator-hub/help-center/integrations/what-is-higgsfield-mcp"
  },
  {
    id: "fal",
    name: "fal",
    title: "fal",
    subtitle: "Image and video models",
    vendor: "fal",
    url: "https://mcp.fal.ai/mcp-relay",
    systemImage: "photo.on.rectangle",
    docsUrl: "https://fal.ai/docs/documentation/setting-up/mcp"
  },
  {
    id: "recraft",
    name: "recraft",
    title: "Recraft",
    subtitle: "Raster and vector image generation",
    vendor: "Recraft",
    url: "https://mcp.recraft.ai/mcp",
    systemImage: "photo",
    docsUrl: "https://www.recraft.ai/docs/mcp-reference/remote-server"
  },
  {
    id: "bfl",
    name: "flux",
    title: "FLUX",
    subtitle: "Image and video generation",
    vendor: "Black Forest Labs",
    url: "https://mcp.bfl.ai",
    systemImage: "photo",
    docsUrl: "https://docs.bfl.ai/api_integration/mcp_integration"
  },
  {
    id: "ideogram",
    name: "ideogram",
    title: "Ideogram",
    subtitle: "Image generation and editing",
    vendor: "Ideogram",
    url: "https://mcp.ideogram.ai/mcp",
    systemImage: "photo",
    docsUrl: "https://ideogram.ai/features/mcp"
  }
];
