/**
 * Design tab capture fixtures (`?parity=1&fixture=design`): a pack catalog
 * shaped like the staged `design-pack/index.json`, design projects like the
 * live-eval runs of 2026-10-09, and their preview lists. Covers come from
 * `/parity-design/<project>-cover.jpg` when that file is served (a local copy
 * of an eval run's covers — not committed); otherwise the card glyph shows.
 */

export const PARITY_DESIGN_PACK = {
  available: true,
  // Runtime `DESIGN_OUTPUT_TYPES` order and `DESIGN_OUTPUT_TYPE_PRESENTATION` copy.
  outputTypes: [
    {
      id: "auto",
      skill: "design-auto",
      title: "Auto",
      icon: "sparkle",
      description: "Mokun picks the medium that fits your brief."
    },
    {
      id: "deck",
      skill: "design-deck",
      title: "Slides",
      icon: "presentation-chart",
      description: "A 16:9 slide deck in one HTML file, ready to present or export."
    },
    {
      id: "app_mockup",
      skill: "design-app-mockup",
      title: "Mobile app",
      icon: "rocket-launch",
      description: "App screens and flows in a realistic phone, tablet or desktop frame."
    },
    {
      id: "website",
      skill: "design-website",
      title: "Website",
      icon: "globe",
      description: "A responsive landing page or website, from phone to desktop."
    },
    {
      id: "document",
      skill: "design-document",
      title: "Document",
      icon: "file-text",
      description: "A designed long-form page or report that prints cleanly."
    },
    {
      id: "dashboard",
      skill: "design-dashboard",
      title: "Dashboard",
      icon: "chart-bar",
      description: "A data dashboard drawn from your numbers or clear sample data."
    },
    {
      id: "research",
      skill: "design-research",
      title: "Research",
      icon: "magnifying-glass",
      description: "A researched report page with every source cited and linked."
    },
    {
      id: "wireframe",
      skill: "design-wireframe",
      title: "Wireframe",
      icon: "pencil-simple",
      description: "Low-fidelity screens and user flows on a whiteboard."
    },
    {
      id: "animation",
      skill: "design-animation",
      title: "Animation",
      icon: "video",
      description: "An animated scene or motion piece in HTML, CSS and JavaScript."
    },
    {
      id: "object_3d",
      skill: "design-object-3d",
      title: "3D object",
      icon: "planet",
      description: "A 3D object or scene in the page that you can orbit and inspect."
    },
    {
      id: "resume",
      skill: "design-resume",
      title: "Résumé",
      icon: "briefcase",
      description: "A one- or two-page résumé that looks sharp on screen and paper."
    },
    {
      id: "html_email",
      skill: "design-html-email",
      title: "HTML email",
      icon: "envelope",
      description: "An email built with tables and inline CSS that survives every inbox."
    },
    {
      id: "color_type",
      skill: "design-color-type",
      title: "Color + type pairing",
      icon: "paint-brush",
      description: "A palette and type pairing laid out as a specimen board."
    },
    {
      id: "design_system",
      skill: "design-design-system",
      title: "Design system",
      icon: "palette",
      description: "Colors, type and components captured from a site, code or screens."
    },
    {
      id: "blank",
      skill: "design-blank",
      title: "Blank",
      icon: "note-pencil",
      description: "A free-form page with no preset — the brief decides everything."
    }
  ],
  defaultOutputType: "auto",
  templates: [
    {
      id: "html-ppt-zhangzara-monochrome",
      outputType: "deck",
      skill: "design-deck",
      title: "Monochrome",
      description: "Ivory ledger paper with all-black type; Lora serif headlines, Jost body.",
      guide: ""
    },
    {
      id: "html-ppt-zhangzara-soft-editorial",
      outputType: "deck",
      skill: "design-deck",
      title: "Soft Editorial",
      description: "Cormorant Garamond serif on warm paper with sage, blush, and lemon accents.",
      guide: ""
    },
    {
      id: "html-ppt-zhangzara-blue-professional",
      outputType: "deck",
      skill: "design-deck",
      title: "Blue Professional",
      description: "Cream paper background with electric cobalt blue accents.",
      guide: ""
    },
    {
      id: "html-ppt-pitch-deck",
      outputType: "deck",
      skill: "design-deck",
      title: "Pitch Deck",
      description: "Demo-day pitch: hook, traction, moat, and the raise.",
      guide: ""
    },
    {
      id: "mobile-app",
      outputType: "app_mockup",
      skill: "design-app-mockup",
      title: "Mobile App",
      description: "A mobile-app screen inside a pixel-accurate iPhone frame.",
      guide: ""
    },
    {
      id: "mobile-onboarding",
      outputType: "app_mockup",
      skill: "design-app-mockup",
      title: "Mobile Onboarding",
      description: "A multi-screen onboarding flow as three phone frames.",
      guide: ""
    },
    {
      id: "web-prototype",
      outputType: "app_mockup",
      skill: "design-app-mockup",
      title: "Web Prototype",
      description: "General-purpose desktop web prototype.",
      guide: ""
    },
    {
      id: "saas-landing",
      outputType: "website",
      skill: "design-website",
      title: "Saas Landing",
      description: "Single-page SaaS landing with hero, features, pricing and CTA.",
      guide: ""
    },
    {
      id: "waitlist-page",
      outputType: "website",
      skill: "design-website",
      title: "Waitlist Page",
      description: "Minimal pre-launch landing with email capture.",
      guide: ""
    },
    {
      id: "pricing-page",
      outputType: "website",
      skill: "design-website",
      title: "Pricing Page",
      description: "Plan tiers and a feature comparison table.",
      guide: ""
    },
    {
      id: "docs-page",
      outputType: "website",
      skill: "design-website",
      title: "Docs Page",
      description: "Navigation, article body and table of contents.",
      guide: ""
    }
  ],
  designSystems: [
    {
      id: "default",
      title: "Neutral Modern",
      category: "Starter",
      summary: "A clean, product-oriented default.",
      swatches: ["#FAFAFA", "#111111", "#2F6FEB", "#6B6B6B"]
    },
    {
      id: "minimal",
      title: "Minimal",
      category: "Modern & Minimal",
      summary: "Whitespace, clean typography, restrained color.",
      swatches: ["#0C0C09", "#312C85", "#16A34A", "#D97706"]
    },
    {
      id: "editorial",
      title: "Editorial",
      category: "Creative & Artistic",
      summary: "Magazine-inspired serif typography and structured grids.",
      swatches: ["#111111", "#F1F1F1", "#16A34A", "#D97706"]
    },
    {
      id: "modern",
      title: "Modern",
      category: "Modern & Minimal",
      summary: "Serif typography, minimal palettes, clean layouts.",
      swatches: ["#553F83", "#111111", "#16A34A", "#D97706"]
    },
    {
      id: "brutalism",
      title: "Brutalism",
      category: "Bold & Expressive",
      summary: "Raw grids, heavy type, stark contrast.",
      swatches: ["#000000", "#FFFFFF", "#FF3B30", "#FFD60A"]
    },
    {
      id: "luxury",
      title: "Luxury",
      category: "Elegant",
      summary: "Refined serif, deep tones and gold accents.",
      swatches: ["#1C1917", "#C8A96A", "#F5F0E6", "#57534E"]
    },
    {
      id: "acme-brand",
      title: "Acme Brand",
      category: "Ours",
      summary: "Imported from the Acme brand folder.",
      swatches: ["#0F766E", "#F0FDFA", "#134E4A", "#F59E0B"],
      imported: true
    }
  ]
};

const root = "/Users/dev/Library/Application Support/mokun/Chat Projects/Projects";

export const PARITY_DESIGN_PROJECTS = [
  {
    id: "deck-bikeshare-fixed",
    name: "Pitch deck for a bike-sharing startup in Vienna",
    design: {
      outputType: "deck",
      template: "html-ppt-pitch-deck",
      designSystem: "minimal",
      folderId: "folder-viad",
      // Opened from a chat of the "Brand" chat project ("Open in Design").
      origin: { projectId: "brand", sessionId: "s-origin", title: "Logo sketches" }
    }
  },
  {
    id: "app-fitness",
    name: "Onboarding for a fitness app, calm and spacious",
    design: {
      outputType: "app_mockup",
      template: "mobile-onboarding",
      designSystem: "editorial",
      folderId: "folder-viad"
    }
  },
  {
    id: "web-notes",
    name: "Landing page for a note-taking app for students",
    design: { outputType: "website", template: "saas-landing", designSystem: "modern" }
  },
  {
    id: "wire-recipes",
    name: "Wireframes for a recipe app",
    design: { outputType: "wireframe", designSystem: "default" }
  },
  {
    id: "dash-shop",
    name: "Dashboard for an online shop",
    design: { outputType: "dashboard", designSystem: "clean" }
  }
].map((project, index) => ({
  ...project,
  workspaceRoot: `${root}/${project.id}`,
  icon: "palette",
  color: "teal",
  summary: project.name,
  documentCount: 0,
  readOnlyPathCount: 0,
  // The record's stamps: updatedAt in epoch seconds, lastViewedAt in milliseconds.
  updatedAt: Date.UTC(2026, 9, 9, 1 - index) / 1000,
  // Round 4 R1: when each design was last opened (any client); the third one first.
  ...(index < 3 ? { lastViewedAt: Date.UTC(2026, 9, 10, index === 2 ? 9 : 3 - index) } : {})
}));

/** Design folders (UI: "Projects") of the parity fixture; two of the designs sit in the first one. */
export const PARITY_DESIGN_FOLDERS = [
  {
    id: "folder-viad",
    name: "VIAD Bike Sharing",
    icon: "rocket-launch",
    color: "terracotta",
    pinned: true,
    createdAt: Date.UTC(2026, 9, 8) / 1000,
    updatedAt: Date.UTC(2026, 9, 10) / 1000,
    readOnlyPathCount: 0,
    documentCount: 0
  },
  {
    id: "folder-autumn",
    name: "Autumn campaign",
    icon: "leaf",
    color: "sage",
    createdAt: Date.UTC(2026, 9, 7) / 1000,
    updatedAt: Date.UTC(2026, 9, 9) / 1000,
    readOnlyPathCount: 0,
    documentCount: 0
  }
];

/** The preview list of an open design project: one folder, three variant pages. */
export function parityDesignPreviews(projectRoot: string): unknown {
  const folder = `${projectRoot}/chats/s-populated/artifacts/viad-pitch`;
  return {
    success: true,
    units: [
      {
        sessionId: "s-populated",
        unit: "artifacts/viad-pitch",
        modifiedAt: 3,
        // A deck: PowerPoint makes sense (runtime C2 `exports`).
        exports: ["pdf", "png", "html", "zip", "pptx", "pptx_image"],
        pages: [
          {
            ref: "artifacts/viad-pitch/viad.html",
            absolutePath: `${folder}/viad.html`,
            title: "VIAD — Bike Sharing Vienna",
            modifiedAt: 1,
            size: 1,
            canOpenInDesign: true
          },
          {
            ref: "artifacts/viad-pitch/viad-dark.html",
            absolutePath: `${folder}/viad-dark.html`,
            title: "VIAD (Dark)",
            modifiedAt: 2,
            size: 1
          },
          {
            ref: "artifacts/viad-pitch/viad-editorial.html",
            absolutePath: `${folder}/viad-editorial.html`,
            title: "VIAD (Editorial)",
            modifiedAt: 3,
            size: 1
          }
        ]
      },
      {
        sessionId: "s-populated",
        unit: "artifacts/viad-teaser",
        modifiedAt: 1,
        // Running animations: recordings make sense (round 4 R7).
        exports: ["mp4", "gif", "webm", "html", "zip"],
        pages: [
          {
            ref: "artifacts/viad-teaser/teaser.html",
            absolutePath: `${projectRoot}/chats/s-populated/artifacts/viad-teaser/teaser.html`,
            title: "VIAD teaser",
            modifiedAt: 1,
            size: 1
          }
        ]
      },
      {
        sessionId: "s-populated",
        unit: "artifacts/viad-onepager",
        modifiedAt: 0,
        exports: ["pdf", "png", "html", "zip"],
        pages: [
          {
            ref: "artifacts/viad-onepager/index.html",
            absolutePath: `${projectRoot}/chats/s-populated/artifacts/viad-onepager/index.html`,
            title: "VIAD one-pager",
            modifiedAt: 0,
            size: 1
          }
        ]
      }
    ]
  };
}

/** A cover from the local eval copy, base64 like the runtime sends it; null when not served. */
export async function parityDesignCover(projectId: string): Promise<unknown> {
  try {
    const response = await fetch(`/parity-design/${projectId}-cover.jpg`);
    if (!response.ok || !response.headers.get("content-type")?.includes("image")) {
      return { cover: null };
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return {
      cover: {
        ref: "artifacts/cover.html",
        sessionId: "s-populated",
        modifiedAt: 1,
        jpegBase64: btoa(binary)
      }
    };
  } catch {
    return { cover: null };
  }
}

/** A chat's files: one session page and a library copy handed off from a design (provenance, no live link). */
export function parityChatFiles(): unknown {
  return {
    success: true,
    sessionRoot: `${root}/brand/chats/s-populated`,
    libraryRoot: `${root}/brand/library`,
    entries: [
      {
        path: "library/VIAD pitch/pages/viad-pitch/viad.html",
        category: "library",
        absolutePath: `${root}/brand/library/VIAD pitch/pages/viad-pitch/viad.html`,
        size: 18_400,
        modifiedAt: Date.UTC(2026, 9, 14),
        handedOffFrom: {
          designProjectId: "deck-bikeshare-fixed",
          designName: "Pitch deck",
          folderName: "VIAD Bike Sharing",
          handedOffAt: Date.UTC(2026, 9, 14)
        }
      },
      {
        path: "artifacts/viad-pitch/viad.html",
        category: "created",
        absolutePath: `${root}/brand/chats/s-populated/artifacts/viad-pitch/viad.html`,
        size: 9_200,
        modifiedAt: Date.UTC(2026, 9, 15)
      }
    ]
  };
}
