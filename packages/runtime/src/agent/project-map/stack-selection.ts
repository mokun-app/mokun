/**
 * The bootstrap catalog's stack ids. The model names one; the harness never
 * reads a stack off the user's wording.
 */
import type { StackFamily, StackId } from "./stack-bootstrap-types.js";

const VALID_STACKS = new Set<StackId>([
  "vite-react",
  "next-app",
  "next-prisma",
  "next-fullstack",
  "vanilla-web",
  "python-app",
  "python-flask",
  "django",
  "rust-cli",
  "rust-lib",
  "go-cli",
  "swift-spm-cli",
  "swiftui-macos-spm",
  "swiftui-xcode-macos",
  "rails-api"
]);

export function isValidStackId(value: string): value is StackId {
  return VALID_STACKS.has(value as StackId);
}

/** Catalog ids, in catalog order. */
export function listValidStackIds(): StackId[] {
  return [...VALID_STACKS];
}

export function stackFamily(stackId: StackId): StackFamily {
  if (stackId.startsWith("next") || stackId === "vite-react") return "node";
  if (stackId.startsWith("python") || stackId === "django") return "python";
  if (stackId.startsWith("rust")) return "rust";
  if (stackId === "go-cli") return "go";
  if (stackId.startsWith("swift")) return "swift";
  if (stackId === "rails-api") return "ruby";
  return "vanilla";
}
