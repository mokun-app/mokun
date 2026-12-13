import { normalizeProjectPath } from "./path-roles.js";

export interface RolePattern {
  pattern: RegExp;
  role: string;
}

/** A required entry file; `candidates` lists interchangeable paths (e.g. .tsx/.jsx). */
export interface StackEntryFileRequirement {
  label: string;
  candidates: string[];
}

/**
 * Declarative runnable-verification spec owned by the profile, so `runnable-gate.ts`
 * iterates over data instead of re-branching on `profile.id`. A new stack that needs
 * entry-file checks is a profile entry, not an edit to the gate.
 */
export interface StackRunnableSpec {
  /** Entry files that must exist before the project can run. */
  entryFiles?: StackEntryFileRequirement[];
  /** Name for the entry-files check row (defaults to "entry-files"). */
  entryCheckName?: string;
  /** Selects a framework-specific build verifier by capability, not by id string. */
  frameworkBuild?: "nextjs";
}

export interface StackProfile {
  id: string;
  label: string;
  canonicalPaths: Record<string, string>;
  rolePatterns: RolePattern[];
  /** Roles every package/app directory legitimately owns once (e.g. one views module per app). */
  perDirectoryRoles?: string[];
  keyExistingPatterns: RegExp[];
  /** Optional runnable-verification data; absent for stacks with no entry-file gate. */
  runnable?: StackRunnableSpec;
}

const NEXTJS_PROFILE: StackProfile = {
  id: "nextjs-app-router",
  label: "Next.js App Router",
  canonicalPaths: {
    "auth.login": "src/app/(auth)/login/page.tsx",
    "auth.login.api": "src/app/api/auth/login/route.ts",
    "app.middleware": "middleware.ts",
    "db.schema": "prisma/schema.prisma",
    "app.root.layout": "src/app/layout.tsx",
    "admin.layout": "src/app/admin/layout.tsx",
    "auth.library": "src/lib/auth.ts"
  },
  rolePatterns: [
    { pattern: /(?:^|\/)api\/auth\/login\/route\.(?:ts|js)$/i, role: "auth.login.api" },
    { pattern: /(?:^|\/)login\/page\.(?:tsx|jsx|ts|js)$/i, role: "auth.login" },
    { pattern: /^(?:src\/)?middleware\.ts$/i, role: "app.middleware" },
    { pattern: /^prisma\/schema\.prisma$/i, role: "db.schema" },
    { pattern: /^(?:src\/)?app\/layout\.(?:tsx|jsx)$/i, role: "app.root.layout" },
    { pattern: /^(?:src\/)?app\/admin\/layout\.(?:tsx|jsx)$/i, role: "admin.layout" },
    { pattern: /^(?:src\/)?lib\/auth\.(?:ts|tsx|js|jsx)$/i, role: "auth.library" }
  ],
  keyExistingPatterns: [
    /^prisma\/schema\.prisma$/i,
    /^(?:src\/)?middleware\.ts$/i,
    /^(?:src\/)?app\/layout\.(?:tsx|jsx)$/i,
    /^(?:src\/)?app\/page\.(?:tsx|jsx)$/i,
    /\/login\/page\.(?:tsx|jsx)$/i,
    /package\.json$/i
  ],
  runnable: {
    entryCheckName: "nextjs-entry-files",
    entryFiles: [
      { label: "src/app/layout.tsx", candidates: ["src/app/layout.tsx", "src/app/layout.jsx"] },
      { label: "src/app/page.tsx", candidates: ["src/app/page.tsx", "src/app/page.jsx"] }
    ],
    frameworkBuild: "nextjs"
  }
};

const EXPRESS_PROFILE: StackProfile = {
  id: "express-api",
  label: "Express API",
  canonicalPaths: {
    "api.entry": "src/index.ts",
    "api.app": "src/app.ts",
    "api.routes": "src/routes/index.ts"
  },
  rolePatterns: [
    { pattern: /^(?:src\/)?index\.(?:ts|js)$/i, role: "api.entry" },
    { pattern: /^(?:src\/)?app\.(?:ts|js)$/i, role: "api.app" },
    { pattern: /^(?:src\/)?routes\/index\.(?:ts|js)$/i, role: "api.routes" },
    { pattern: /^(?:src\/)?middleware\/auth\.(?:ts|js)$/i, role: "auth.middleware" }
  ],
  keyExistingPatterns: [
    /^(?:src\/)?index\.(?:ts|js)$/i,
    /^(?:src\/)?app\.(?:ts|js)$/i,
    /package\.json$/i
  ]
};

const REACT_SPA_PROFILE: StackProfile = {
  id: "react-spa",
  label: "React SPA",
  canonicalPaths: {
    "spa.entry": "src/main.tsx",
    "spa.root": "src/App.tsx"
  },
  rolePatterns: [
    { pattern: /^src\/main\.(?:tsx|jsx)$/i, role: "spa.entry" },
    { pattern: /^src\/App\.(?:tsx|jsx)$/i, role: "spa.root" },
    { pattern: /^index\.html$/i, role: "spa.html" }
  ],
  keyExistingPatterns: [/^src\/main\.(?:tsx|jsx)$/i, /^src\/App\.(?:tsx|jsx)$/i, /^index\.html$/i],
  runnable: {
    entryFiles: [
      { label: "src/main.tsx", candidates: ["src/main.tsx", "src/main.jsx"] },
      { label: "src/App.tsx", candidates: ["src/App.tsx", "src/App.jsx"] }
    ]
  }
};

const DJANGO_PROFILE: StackProfile = {
  id: "django",
  label: "Django",
  canonicalPaths: {
    "django.manage": "manage.py",
    "django.urls": "config/urls.py",
    "django.settings": "config/settings.py"
  },
  rolePatterns: [
    { pattern: /^manage\.py$/i, role: "django.manage" },
    { pattern: /^(?:config|project)\/urls\.py$/i, role: "django.urls" },
    { pattern: /^(?:config|project)\/settings\.py$/i, role: "django.settings" },
    { pattern: /\/views\.py$/i, role: "django.views.module" },
    { pattern: /\/models\.py$/i, role: "django.models.module" }
  ],
  perDirectoryRoles: ["django.views.module", "django.models.module"],
  keyExistingPatterns: [/^manage\.py$/i, /urls\.py$/i, /settings\.py$/i]
};

const RAILS_PROFILE: StackProfile = {
  id: "rails",
  label: "Ruby on Rails",
  canonicalPaths: {
    "rails.routes": "config/routes.rb",
    "rails.application": "config/application.rb"
  },
  rolePatterns: [
    { pattern: /^config\/routes\.rb$/i, role: "rails.routes" },
    { pattern: /^config\/application\.rb$/i, role: "rails.application" },
    { pattern: /^app\/controllers\/application_controller\.rb$/i, role: "rails.app_controller" },
    { pattern: /^app\/controllers\/sessions_controller\.rb$/i, role: "auth.login" }
  ],
  keyExistingPatterns: [/^config\/routes\.rb$/i, /^app\/controllers\//i]
};

const PYTHON_APP_PROFILE: StackProfile = {
  id: "python-app",
  label: "Python application",
  canonicalPaths: {
    "python.main": "src/main.py",
    "python.pyproject": "pyproject.toml"
  },
  rolePatterns: [
    { pattern: /^pyproject\.toml$/i, role: "python.pyproject" },
    { pattern: /^src\/[\w-]+\/main\.py$/i, role: "python.main" }
  ],
  keyExistingPatterns: [/^pyproject\.toml$/i, /^\.venv\//i, /^tests\//i]
};

const PYTHON_FLASK_PROFILE: StackProfile = {
  id: "python-flask",
  label: "Flask API",
  canonicalPaths: {
    "flask.app": "src/app/main.py"
  },
  rolePatterns: [
    { pattern: /^src\/[\w-]+\/main\.py$/i, role: "flask.app" },
    { pattern: /^pyproject\.toml$/i, role: "python.pyproject" }
  ],
  keyExistingPatterns: [/^pyproject\.toml$/i, /^\.venv\//i]
};

const RUST_CLI_PROFILE: StackProfile = {
  id: "rust-cli",
  label: "Rust CLI",
  canonicalPaths: {
    "rust.main": "src/main.rs",
    "rust.manifest": "Cargo.toml"
  },
  rolePatterns: [
    { pattern: /^Cargo\.toml$/i, role: "rust.manifest" },
    { pattern: /^src\/main\.rs$/i, role: "rust.main" },
    { pattern: /^src\/lib\.rs$/i, role: "rust.lib" }
  ],
  keyExistingPatterns: [/^Cargo\.toml$/i, /^src\/main\.rs$/i]
};

const RUST_LIB_PROFILE: StackProfile = {
  id: "rust-lib",
  label: "Rust library",
  canonicalPaths: {
    "rust.lib": "src/lib.rs",
    "rust.manifest": "Cargo.toml"
  },
  rolePatterns: [
    { pattern: /^Cargo\.toml$/i, role: "rust.manifest" },
    { pattern: /^src\/lib\.rs$/i, role: "rust.lib" }
  ],
  keyExistingPatterns: [/^Cargo\.toml$/i, /^src\/lib\.rs$/i]
};

const GO_CLI_PROFILE: StackProfile = {
  id: "go-cli",
  label: "Go CLI",
  canonicalPaths: {
    "go.main": "main.go",
    "go.mod": "go.mod"
  },
  rolePatterns: [
    { pattern: /^go\.mod$/i, role: "go.mod" },
    { pattern: /^main\.go$/i, role: "go.main" },
    { pattern: /^cmd\/[\w-]+\/main\.go$/i, role: "go.cmd.main" }
  ],
  keyExistingPatterns: [/^go\.mod$/i, /^main\.go$/i]
};

const SWIFT_SPM_PROFILE: StackProfile = {
  id: "swift-spm",
  label: "Swift Package Manager",
  canonicalPaths: {
    "swift.package": "Package.swift",
    "swift.main": "Sources/main.swift"
  },
  rolePatterns: [
    { pattern: /^Package\.swift$/i, role: "swift.package" },
    { pattern: /^Sources\/[\w-]+\/main\.swift$/i, role: "swift.main" }
  ],
  keyExistingPatterns: [/^Package\.swift$/i, /^Sources\//i]
};

const SWIFTUI_MACOS_PROFILE: StackProfile = {
  id: "swiftui-macos",
  label: "SwiftUI macOS",
  canonicalPaths: {
    "swiftui.app": "Sources/App/App.swift",
    "swiftui.content": "Sources/App/ContentView.swift"
  },
  rolePatterns: [
    { pattern: /^Package\.swift$/i, role: "swift.package" },
    { pattern: /^Sources\/[\w-]+\/App\.swift$/i, role: "swiftui.app" },
    { pattern: /^Sources\/[\w-]+\/ContentView\.swift$/i, role: "swiftui.content" },
    { pattern: /^App\.xcodeproj\/project\.pbxproj$/i, role: "xcode.project" }
  ],
  keyExistingPatterns: [/^Package\.swift$/i, /^Sources\//i, /^App\.xcodeproj\//i]
};

const SWIFTUI_XCODE_PROFILE: StackProfile = {
  id: "swiftui-xcode",
  label: "SwiftUI Xcode project",
  canonicalPaths: {
    "xcode.project": "App.xcodeproj/project.pbxproj",
    "swiftui.app": "App/App.swift"
  },
  rolePatterns: [
    { pattern: /^App\.xcodeproj\/project\.pbxproj$/i, role: "xcode.project" },
    { pattern: /^App\/App\.swift$/i, role: "swiftui.app" },
    { pattern: /^App\/ContentView\.swift$/i, role: "swiftui.content" }
  ],
  keyExistingPatterns: [/^App\.xcodeproj\//i, /^App\/App\.swift$/i]
};

const VANILLA_WEB_PROFILE: StackProfile = {
  id: "vanilla-web",
  label: "Vanilla web",
  canonicalPaths: {
    "web.html": "index.html",
    "web.js": "js/main.js",
    "web.css": "css/styles.css"
  },
  rolePatterns: [
    { pattern: /^index\.html$/i, role: "web.html" },
    { pattern: /^js\/[\w-]+\.js$/i, role: "web.js" },
    { pattern: /^css\/[\w-]+\.css$/i, role: "web.css" }
  ],
  keyExistingPatterns: [/^index\.html$/i, /^js\//i]
};

const GENERIC_PROFILE: StackProfile = {
  id: "generic",
  label: "Generic",
  canonicalPaths: {},
  rolePatterns: [
    { pattern: /^package\.json$/i, role: "manifest.package" },
    { pattern: /^README\.md$/i, role: "docs.readme" },
    { pattern: /^prisma\/schema\.prisma$/i, role: "db.schema" }
  ],
  keyExistingPatterns: [/package\.json$/i, /README\.md$/i]
};

export const STACK_PROFILES: StackProfile[] = [
  NEXTJS_PROFILE,
  EXPRESS_PROFILE,
  REACT_SPA_PROFILE,
  DJANGO_PROFILE,
  RAILS_PROFILE,
  PYTHON_APP_PROFILE,
  PYTHON_FLASK_PROFILE,
  RUST_CLI_PROFILE,
  RUST_LIB_PROFILE,
  GO_CLI_PROFILE,
  SWIFT_SPM_PROFILE,
  SWIFTUI_MACOS_PROFILE,
  SWIFTUI_XCODE_PROFILE,
  VANILLA_WEB_PROFILE,
  GENERIC_PROFILE
];

const PROFILE_BY_ID = new Map(STACK_PROFILES.map((profile) => [profile.id, profile]));

export function getStackProfile(stackId: string | undefined): StackProfile {
  if (stackId && PROFILE_BY_ID.has(stackId)) {
    return PROFILE_BY_ID.get(stackId)!;
  }
  return GENERIC_PROFILE;
}

export function inferRoleForStack(relPath: string, stackId?: string): string | undefined {
  const p = normalizeProjectPath(relPath);
  const primary = getStackProfile(stackId);
  for (const { pattern, role } of primary.rolePatterns) {
    if (pattern.test(p)) return role;
  }
  if (primary.id !== "generic") {
    for (const { pattern, role } of GENERIC_PROFILE.rolePatterns) {
      if (pattern.test(p)) return role;
    }
  }
  return undefined;
}

export function resolvePackageStack(
  packageRoot: string,
  markers: {
    hasNext?: boolean;
    hasReact?: boolean;
    hasExpress?: boolean;
    hasDjango?: boolean;
    hasRails?: boolean;
    hasRust?: boolean;
    hasRustLib?: boolean;
    hasGo?: boolean;
    hasSwift?: boolean;
    hasXcodeProj?: boolean;
    hasPython?: boolean;
    hasVanilla?: boolean;
  }
): string {
  if (markers.hasNext) return "nextjs-app-router";
  if (markers.hasExpress) return "express-api";
  if (markers.hasReact) return "react-spa";
  if (markers.hasDjango) return "django";
  if (markers.hasRails) return "rails";
  if (markers.hasRust) return markers.hasRustLib ? "rust-lib" : "rust-cli";
  if (markers.hasGo) return "go-cli";
  if (markers.hasSwift) return markers.hasXcodeProj ? "swiftui-xcode" : "swiftui-macos";
  if (markers.hasPython) return "python-app";
  if (markers.hasVanilla) return "vanilla-web";
  // Last-ditch guess from the folder's own name. Match whole path segments/words
  // (e.g. `packages/api`, `apps/web`) — NOT substrings, so `rapid-forms` doesn't
  // read as an "api" and `webhook-worker` doesn't read as "web".
  const segments = packageRoot
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (segments.includes("api") || segments.includes("server")) return "express-api";
  if (segments.includes("web") || segments.includes("ui")) return "react-spa";
  return "generic";
}
