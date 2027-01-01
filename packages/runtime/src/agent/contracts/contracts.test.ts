import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CONTRACT_MAP_JSON_REL,
  ensureContractMap,
  formatContractMapPrompt,
  loadContractMap,
  shouldEnableContractMap,
  workspaceContractCheck
} from "./index.js";
import { makeTempDir } from "@mokun/core/test-support";

async function makeWorkspace(files: Record<string, string>): Promise<string> {
  const root = await makeTempDir("mokun-contracts-");
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content, "utf8");
  }
  return root;
}

describe("project contracts", () => {
  it("shouldEnableContractMap lists names for a growing tree, never an existing one", () => {
    expect(shouldEnableContractMap({ mapAlreadyExists: true })).toBe(true);
    expect(shouldEnableContractMap({ mapAlreadyExists: true, occupancy: "existing" })).toBe(false);
    expect(shouldEnableContractMap({ occupancy: "existing" })).toBe(false);
    expect(shouldEnableContractMap({ occupancy: "sparse" })).toBe(true);
    expect(shouldEnableContractMap({ occupancy: "empty" })).toBe(false);
    expect(shouldEnableContractMap({ greenfield: true, largeTask: true } as never)).toBe(false);
  });

  it("extracts canonical symbols and bindings", async () => {
    const root = await makeWorkspace({
      "src/game/state.ts": `
        export interface GameState { score: number }
        export function updateScore(state: GameState, delta: number) { return state.score + delta }
        export const STORAGE_KEY = "game-state";
        localStorage.setItem("mokun-game-state", "x");
      `,
      "src/app/page.tsx": `
        export function ScoreBoard() {
          return <main className="score-panel is-active" />;
        }
      `
    });

    const { map, findings } = await ensureContractMap(root);

    expect(findings).toEqual([]);
    expect(map.symbols.some((symbol) => symbol.name === "GameState")).toBe(true);
    expect(map.symbols.some((symbol) => symbol.name === "ScoreBoard")).toBe(true);
    expect(
      map.bindings.some(
        (binding) => binding.kind === "storage" && binding.key === "mokun-game-state"
      )
    ).toBe(true);
    expect(
      map.bindings.some((binding) => binding.kind === "css" && binding.key === "score-panel")
    ).toBe(true);
    expect(
      map.shapes.some((shape) => shape.name === "GameState" && shape.properties.includes("score"))
    ).toBe(true);
    expect(
      map.signatures.some(
        (signature) => signature.name === "updateScore" && signature.parameters.includes("state")
      )
    ).toBe(true);
    expect(await loadContractMap(root)).not.toBeNull();
    expect(formatContractMapPrompt(map)).toContain("GameState");
    expect(formatContractMapPrompt(map)).toContain("Canonical shapes");
    expect(formatContractMapPrompt(map)).toContain("Canonical API signatures");
  });

  it("extracts shapes across common greenfield stacks", async () => {
    const root = await makeWorkspace({
      "app/models.py": `
class UserCard:
    display_name: str
    avatar_url: str
`,
      "src/user.rs": `
pub struct UserCard {
    pub display_name: String,
    pub avatar_url: String,
}
`,
      "internal/user.go": `
type UserCard struct {
    DisplayName string
    AvatarURL string
}
`,
      "app/UserCard.swift": `
struct UserCard {
    let displayName: String
    var avatarURL: String
}
`
    });

    const { map } = await ensureContractMap(root);

    expect(
      map.shapes.some(
        (shape) => shape.path === "app/models.py" && shape.properties.includes("display_name")
      )
    ).toBe(true);
    expect(
      map.shapes.some(
        (shape) => shape.path === "src/user.rs" && shape.properties.includes("avatar_url")
      )
    ).toBe(true);
    expect(
      map.shapes.some(
        (shape) => shape.path === "internal/user.go" && shape.properties.includes("DisplayName")
      )
    ).toBe(true);
    expect(
      map.shapes.some(
        (shape) => shape.path === "app/UserCard.swift" && shape.properties.includes("displayName")
      )
    ).toBe(true);
  });

  it("detects naming drift introduced in changed files", async () => {
    const root = await makeWorkspace({
      "src/game/state.ts": "export interface GameState { score: number }\n"
    });
    await ensureContractMap(root);

    await writeFile(
      path.join(root, "src/game/status.ts"),
      "export interface GameStatus { score: number }\n",
      "utf8"
    );

    const raw = await workspaceContractCheck(root, { paths: ["src/game/status.ts"] });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ canonical: string; candidate: string }>;
    };

    expect(result.success).toBe(true);
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ canonical: "GameState", candidate: "GameStatus" })
      ])
    );
    expect(await loadContractMap(root)).not.toBeNull();
    expect(path.join(root, CONTRACT_MAP_JSON_REL)).toContain(".mokun/project-contracts.json");
  });

  it("detects props/API shape drift after established contracts change", async () => {
    const root = await makeWorkspace({
      "src/user/types.ts": `
        export interface UserCardProps {
          displayName: string;
          avatarUrl: string;
        }
      `
    });
    await ensureContractMap(root);

    await writeFile(
      path.join(root, "src/user/types.ts"),
      `
        export interface UserCardProps {
          username: string;
          avatarUrl: string;
        }
      `,
      "utf8"
    );

    const raw = await workspaceContractCheck(root, { paths: ["src/user/types.ts"] });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ canonical: string; candidate: string; message: string }>;
    };

    expect(result.success).toBe(true);
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          canonical: "UserCardProps.displayName",
          candidate: "UserCardProps.username"
        })
      ])
    );
  });

  it("treats a renamed prop as drift whatever the words, and a Next-style page adds no route binding", async () => {
    const root = await makeWorkspace({
      "src/app/shop/page.tsx": "export default function ShopPage() { return null; }\n",
      "src/card.ts": "export interface CardProps {\n  name: string;\n  id: string;\n}\n"
    });
    const first = await ensureContractMap(root);
    expect(first.map.bindings.some((binding) => binding.key.startsWith("/"))).toBe(false);
    await writeFile(
      path.join(root, "src/card.ts"),
      "export interface CardProps {\n  displayName: string;\n  id: string;\n}\n",
      "utf8"
    );
    const { findings } = await ensureContractMap(root, { changedPaths: ["src/card.ts"] });
    expect(findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ canonical: "CardProps.name", candidate: "CardProps.displayName" })
      ])
    );
  });

  it("detects function signature drift in changed files", async () => {
    const root = await makeWorkspace({
      "src/render.ts": `
        export function renderUserCard(user: User, theme: Theme) {
          return user.name;
        }
      `
    });
    await ensureContractMap(root);

    await writeFile(
      path.join(root, "src/render.ts"),
      `
        export function renderUserCard(profile: User, palette: Theme) {
          return profile.name;
        }
      `,
      "utf8"
    );

    const raw = await workspaceContractCheck(root, { paths: ["src/render.ts"] });
    const result = JSON.parse(raw) as {
      success: boolean;
      findings: Array<{ canonical: string; candidate: string }>;
    };

    expect(result.success).toBe(true);
    expect(result.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          canonical: "renderUserCard(user)",
          candidate: "renderUserCard(profile)"
        })
      ])
    );
  });

  async function findingsAfter(before: string, after: string): Promise<string[]> {
    const root = await makeWorkspace({ "harbour/boats.py": before });
    await ensureContractMap(root);
    await writeFile(path.join(root, "harbour/boats.py"), after, "utf8");
    const { findings } = await ensureContractMap(root, { changedPaths: ["harbour/boats.py"] });
    return findings.map((finding) => `${finding.severity} ${finding.candidate}`);
  }
  const shape = (name: string, method = "") =>
    `class ${name}:\n    length: int\n    berth: str\n${method}\n`;

  it("leaves alone two similar shapes and repeated methods that stood before the change", async () => {
    const enter = "\n    def __init__(self, length, berth):\n        pass\n";
    const leave = "\n    def __init__(self, harbour, tide):\n        pass\n";
    const before = shape("Mooring", enter) + shape("Moorings", leave);
    expect(await findingsAfter(before, `${before}LIMIT = 3\n`)).toEqual([]);
  });

  it("reports a new shape that doubles a standing one, not one that was renamed", async () => {
    const before = shape("Mooring");
    expect(await findingsAfter(before, before + shape("Moorings"))).toContain("error Moorings");
    expect(await findingsAfter(before, shape("Moorings"))).toEqual([]);
  });
});
