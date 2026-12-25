import type { NodeStackManifest } from "../../agent/project-map/stack-bootstrap-types.js";

const NEXT_TS_CONFIG = `{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "forceConsistentCasingInFileNames": true,
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*"]
    },
    "plugins": [{ "name": "next" }]
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
`;

const NEXT_GITIGNORE = `# dependencies
/node_modules
/.pnp
.pnp.js

# testing
/coverage

# next.js
/.next/
/out/

# production
/build

# misc
.DS_Store
*.pem

# debug
npm-debug.log*

# local env files
.env*.local

# vercel
.vercel

# typescript
*.tsbuildinfo
next-env.d.ts

# prisma
prisma/migrations/*/migration_lock.toml
`;

const NPMRC = `save-exact=true
fund=false
audit=false
engine-strict=true
`;

function nextBaseFiles(projectName: string): Record<string, string> {
  return {
    ".npmrc": NPMRC,
    ".gitignore": NEXT_GITIGNORE,
    "tsconfig.json": NEXT_TS_CONFIG,
    "next.config.ts": `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
};

export default nextConfig;
`,
    "postcss.config.mjs": `/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
`,
    "src/app/globals.css": `@import "tailwindcss";
`,
    "src/app/layout.tsx": `import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "${projectName}",
  description: "Built with Next.js",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
`,
    "src/app/page.tsx": `export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-8">
      <h1 className="text-4xl font-bold tracking-tight">${projectName}</h1>
      <p className="mt-4 text-lg text-neutral-600 dark:text-neutral-400">
        Your app is ready — start building features in <code className="font-mono">src/</code>.
      </p>
    </main>
  );
}
`
  };
}

function prismaSchema(): string {
  return `generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

model User {
  id           String   @id @default(cuid())
  email        String   @unique
  passwordHash String
  name         String
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
}
`;
}

function prismaExtras(projectName: string): Record<string, string> {
  return {
    "prisma/schema.prisma": prismaSchema(),
    ".env.example": `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/${projectName}?schema=public"
SESSION_SECRET="change-me-in-production"
ADMIN_EMAIL="admin@example.com"
ADMIN_PASSWORD_HASH=""
`
  };
}

const NEXT_CORE_DEPS = {
  next: "15.5.6",
  react: "19.1.1",
  "react-dom": "19.1.1"
};

const NEXT_CORE_DEV_DEPS = {
  "@tailwindcss/postcss": "4.1.11",
  "@types/node": "22.15.3",
  "@types/react": "19.1.8",
  "@types/react-dom": "19.1.6",
  eslint: "9.30.1",
  "eslint-config-next": "15.5.6",
  postcss: "8.5.3",
  tailwindcss: "4.1.11",
  typescript: "5.8.3"
};

export const NODE_STACK_MANIFESTS: Record<string, NodeStackManifest> = {
  "vite-react": {
    id: "vite-react",
    label: "Vite + React + TypeScript",
    description: "Lightweight SPA — no SSR, minimal dependencies.",
    dependencies: {
      react: "19.1.1",
      "react-dom": "19.1.1"
    },
    devDependencies: {
      "@types/react": "19.1.8",
      "@types/react-dom": "19.1.6",
      "@vitejs/plugin-react": "4.5.2",
      typescript: "5.8.3",
      vite: "6.3.5"
    },
    scripts: {
      dev: "vite",
      build: "tsc -b && vite build",
      preview: "vite preview",
      typecheck: "tsc --noEmit"
    },
    files: (projectName) => ({
      ".npmrc": NPMRC,
      ".gitignore": "node_modules\ndist\n.DS_Store\n*.local\n",
      "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${projectName}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
      "tsconfig.json": `{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "isolatedModules": true,
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true
  },
  "include": ["src"]
}
`,
      "tsconfig.app.json": `{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "isolatedModules": true,
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true
  },
  "include": ["src"]
}
`,
      "tsconfig.node.json": `{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "strict": true,
    "noEmit": true
  },
  "include": ["vite.config.ts"]
}
`,
      "vite.config.ts": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
});
`,
      "src/main.tsx": `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
`,
      "src/App.tsx": `export default function App() {
  return (
    <main style={{ fontFamily: "system-ui", padding: "2rem" }}>
      <h1>${projectName}</h1>
      <p>Your Vite app is ready.</p>
    </main>
  );
}
`,
      "src/index.css": `:root {
  color-scheme: light dark;
}
body {
  margin: 0;
}
`
    })
  },
  "next-app": {
    id: "next-app",
    label: "Next.js App Router + Tailwind 4",
    description: "Standard web app scaffold — SSR, App Router, TypeScript, Tailwind.",
    dependencies: { ...NEXT_CORE_DEPS },
    devDependencies: { ...NEXT_CORE_DEV_DEPS },
    scripts: {
      dev: "next dev",
      build: "next build",
      start: "next start",
      lint: "next lint",
      typecheck: "tsc --noEmit"
    },
    files: (projectName) => nextBaseFiles(projectName)
  },
  "next-prisma": {
    id: "next-prisma",
    label: "Next.js + Prisma + PostgreSQL",
    description: "Web app with database — Prisma schema, env template, postinstall generate.",
    dependencies: {
      ...NEXT_CORE_DEPS,
      "@prisma/client": "6.10.1",
      zod: "3.25.76"
    },
    devDependencies: {
      ...NEXT_CORE_DEV_DEPS,
      prisma: "6.10.1"
    },
    scripts: {
      dev: "next dev",
      build: "next build",
      start: "next start",
      lint: "next lint",
      typecheck: "tsc --noEmit",
      postinstall: "prisma generate",
      "db:generate": "prisma generate",
      "db:migrate": "prisma migrate dev",
      "db:deploy": "prisma migrate deploy"
    },
    files: (projectName) => ({
      ...nextBaseFiles(projectName),
      ...prismaExtras(projectName)
    })
  },
  "next-fullstack": {
    id: "next-fullstack",
    label: "Next.js full-stack (CMS / admin)",
    description:
      "Production-oriented stack — Next, Prisma, auth libs, Radix UI primitives, Zustand. No editor deps (add later).",
    dependencies: {
      ...NEXT_CORE_DEPS,
      "@prisma/client": "6.10.1",
      "@radix-ui/react-dialog": "1.1.17",
      "@radix-ui/react-label": "2.1.10",
      "@radix-ui/react-separator": "1.1.10",
      "@radix-ui/react-slot": "1.3.0",
      bcryptjs: "3.0.2",
      "class-variance-authority": "0.7.1",
      clsx: "2.1.1",
      "iron-session": "8.0.4",
      "lucide-react": "0.525.0",
      nanoid: "5.1.5",
      sharp: "0.34.3",
      "tailwind-merge": "3.3.1",
      zod: "3.25.76",
      zustand: "5.0.6"
    },
    devDependencies: {
      ...NEXT_CORE_DEV_DEPS,
      "@types/bcryptjs": "2.4.6",
      prisma: "6.10.1"
    },
    scripts: {
      dev: "next dev",
      build: "next build",
      start: "next start",
      lint: "next lint",
      typecheck: "tsc --noEmit",
      postinstall: "prisma generate",
      "db:generate": "prisma generate",
      "db:migrate": "prisma migrate dev",
      "db:deploy": "prisma migrate deploy"
    },
    files: (projectName) => ({
      ...nextBaseFiles(projectName),
      ...prismaExtras(projectName)
    })
  }
};

export function getNodeStackManifest(stackId: string): NodeStackManifest | undefined {
  return NODE_STACK_MANIFESTS[stackId];
}

export function listNodeStackSummaries(): Array<{
  id: string;
  label: string;
  description: string;
}> {
  return Object.values(NODE_STACK_MANIFESTS).map((m) => ({
    id: m.id,
    label: m.label,
    description: m.description
  }));
}
