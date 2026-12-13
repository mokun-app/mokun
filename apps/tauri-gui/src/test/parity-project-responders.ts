/** Scripted chat-project and design-surface responders for the parity boot. */

import {
  PARITY_DESIGN_PACK,
  PARITY_DESIGN_FOLDERS,
  PARITY_DESIGN_PROJECTS,
  parityChatFiles,
  parityDesignCover,
  parityDesignPreviews
} from "./fixtures/design.js";
import type { ParityScripted } from "./parity-session-responders.js";

const PARITY_CHAT_PROJECTS = [
  {
    id: "notes",
    name: "Notizen",
    workspaceRoot: "/Users/dev/Library/Application Support/mokun/Chat Projects/Projects/notes",
    icon: "rocket-launch",
    color: "amber",
    summary: "",
    documentCount: 0,
    readOnlyPathCount: 0
  },
  {
    id: "brand",
    name: "Brand",
    workspaceRoot: "/Users/dev/Library/Application Support/mokun/Chat Projects/Projects/brand",
    icon: "chart-bar",
    color: "terracotta",
    summary: "",
    documentCount: 0,
    readOnlyPathCount: 2
  },
  {
    id: "trip-one",
    name: "Reise eins",
    workspaceRoot: "/Users/dev/Library/Application Support/mokun/Chat Projects/Projects/trip-one",
    icon: "airplane-tilt",
    color: "sage",
    summary: "",
    documentCount: 0,
    readOnlyPathCount: 0
  },
  {
    id: "trip-two",
    name: "Reise zwei",
    workspaceRoot: "/Users/dev/Library/Application Support/mokun/Chat Projects/Projects/trip-two",
    icon: "airplane-tilt",
    color: "teal",
    summary: "",
    documentCount: 0,
    readOnlyPathCount: 0
  },
  {
    id: "sport",
    name: "Sport",
    workspaceRoot: "/Users/dev/Library/Application Support/mokun/Chat Projects/Projects/sport",
    icon: "folder",
    color: "amber",
    summary: "",
    documentCount: 0,
    readOnlyPathCount: 0
  },
  {
    id: "default-chat",
    name: "Mokun Chat",
    workspaceRoot: "/Users/dev/Library/Application Support/mokun/Chat Workspace",
    icon: "chat-circle",
    color: "amber",
    summary: "A general chat space for questions, files, and useful side quests.",
    documentCount: 0,
    readOnlyPathCount: 0,
    isSharedChatSpace: true
  }
];

export function registerProjectResponders(scripted: ParityScripted): void {
  const projectMemoryLinks = new Map<string, string[]>([["brand", ["sport"]]]);
  scripted.respondOk("listProjects", () => ({ projects: structuredClone(PARITY_CHAT_PROJECTS) }));
  scripted.respondOk("getChatProject", (params) => {
    const id =
      typeof params === "object" && params !== null && "id" in params
        ? String(params.id)
        : "default-chat";
    const project =
      PARITY_CHAT_PROJECTS.find((entry) => entry.id === id) ?? PARITY_CHAT_PROJECTS[0]!;
    return {
      project: {
        ...project,
        instructions: "",
        memoryLinks: projectMemoryLinks.get(id) ?? [],
        readOnlyPaths: [],
        documents: []
      }
    };
  });
  scripted.respondOk("updateChatProject", (params) => {
    if (typeof params === "object" && params !== null && "id" in params) {
      const id = String(params.id);
      if ("memoryLinks" in params && Array.isArray(params.memoryLinks)) {
        projectMemoryLinks.set(
          id,
          params.memoryLinks.filter((entry): entry is string => typeof entry === "string")
        );
      }
    }
    return { project: params };
  });
  scripted.respondOk("getPendingMcpProjectServers", () => ({ pending: [] }));
}

/** Design tab: pack, folders, covers, previews, comments and page actions. */
export function registerDesignResponders(scripted: ParityScripted): void {
  const covers = new Map<string, unknown>();
  for (const project of PARITY_DESIGN_PROJECTS) {
    void parityDesignCover(project.id).then((cover) => covers.set(project.id, cover));
  }
  scripted.respondOk("getDesignPack", () => PARITY_DESIGN_PACK);
  scripted.respondOk("listProjects", () => ({
    projects: [...PARITY_DESIGN_PROJECTS, ...PARITY_CHAT_PROJECTS],
    designFolders: PARITY_DESIGN_FOLDERS
  }));
  scripted.respondOk("getDesignProjectCover", (params) =>
    typeof params === "object" && params !== null && "id" in params
      ? (covers.get(String(params.id)) ?? { cover: null })
      : { cover: null }
  );
  scripted.respondOk("listChatArtifactPreviews", () =>
    parityDesignPreviews(PARITY_DESIGN_PROJECTS[0]!.workspaceRoot)
  );
  scripted.respondOk("listChatFiles", () => parityChatFiles());
  scripted.respondOk("listArtifactComments", () => ({
    success: true,
    revision: 2,
    comments: [
      {
        id: "cm-1",
        anchor: {
          selector: "section.slide:nth-of-type(3) h2",
          label: "Heading · “Why Vienna”",
          rect: { x: 120, y: 80, width: 640, height: 72 },
          viewport: { width: 1280, height: 720 }
        },
        text: "Shorter headline, and show the station map here",
        author: "user",
        createdAt: "2026-10-09T08:00:00Z"
      }
    ],
    send: { ids: ["cm-1"] }
  }));
  scripted.respondOk("sendArtifactComments", () => ({
    success: true,
    sentIds: ["cm-1"],
    queued: false,
    revision: 3,
    comments: [],
    send: null
  }));
  // No Chromium in the browser fixture: the runtime answers "no picture" (C4).
  scripted.respondOk("getDesignCatalogPreview", () => ({ success: true, jpeg: null }));
  scripted.respondOk("getDesignPageThumbnail", () => ({ success: true }));
  scripted.respondOk("getDesignPageTokens", () => ({
    success: true,
    tokens: [{ name: "--accent", value: "#2f6feb", kind: "color" }]
  }));
  scripted.respondOk("listDesignPageVersions", () => ({ success: true, versions: [] }));
  scripted.respondOk("requestDesignAction", () => ({ success: true, queued: false }));
  // Round 4: last viewed (R1). Native preview: a picked element as a reference (N3),
  // markup's picture (N7, none without Chromium). No browser pane method: the Design
  // tab never drives it; without the desktop bridge the frame shows "Opening preview".
  scripted.respondOk("markChatProjectViewed", () => ({ success: true }));
  scripted.respondOk("admitDesignElementReference", () => ({
    success: true,
    attachment: { id: "ref-1", kind: "reference", label: "Heading · “Ride Vienna”" }
  }));
}
