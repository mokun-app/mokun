export type StackId =
  | "vite-react"
  | "next-app"
  | "next-prisma"
  | "next-fullstack"
  | "vanilla-web"
  | "python-app"
  | "python-flask"
  | "django"
  | "rust-cli"
  | "rust-lib"
  | "go-cli"
  | "swift-spm-cli"
  | "swiftui-macos-spm"
  | "swiftui-xcode-macos"
  | "rails-api";

export type StackFamily = "node" | "python" | "rust" | "go" | "swift" | "ruby" | "vanilla";

export interface BootstrapStackResult {
  ok: boolean;
  stack: StackId;
  family: StackFamily;
  action: "status" | "bootstrap" | "install-only";
  message: string;
  filesWritten?: string[];
  installed?: boolean;
  error?: string;
}

export interface NodeStackManifest {
  id: StackId;
  label: string;
  description: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
  files: (projectName: string) => Record<string, string>;
}

export interface StackSummary {
  id: StackId;
  family: StackFamily;
  label: string;
  description: string;
}
