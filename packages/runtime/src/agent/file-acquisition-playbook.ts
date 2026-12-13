/**
 * Structural acquisition signal — a file name with an asset / archive
 * extension, the same in every language. Prose intent ("download the zip",
 * "télécharge l'archive") is the multilingual overlay's
 * (`refineFileAcquisitionIntent`).
 */
const FILE_EXTENSION_MARKERS =
  /\.(?:zip|tar\.gz|tgz|7z|rar|woff2?|ttf|otf|png|jpe?g|gif|webp|svg|mp3|wav|ogg|glb|gltf|wasm)\b/i;

/**
 * Evidence check ids behind the playbook's last step (`workspace_verify_project`
 * checks asset_integration / integration) — a pass means stop demanding more writes.
 */
export const FILE_ACQUISITION_DONE_CHECKS = [
  "workspace_asset_integration_check",
  "workspace_integration_check"
] as const;

export function sniffFileAcquisitionIntent(input: {
  userMessage: string;
  todos?: Array<{ status: string; content: string }>;
}): boolean {
  const todoText = (input.todos ?? [])
    .filter((item) => item.status !== "completed")
    .map((item) => item.content)
    .join("\n");
  const blob = `${input.userMessage}\n${todoText}`;
  return FILE_EXTENSION_MARKERS.test(blob);
}

export function acquisitionChecksAlreadyPassed(
  ledger:
    | {
        all(): readonly { checkId: string; outcome: string }[];
      }
    | undefined
): boolean {
  if (!ledger) return false;
  const done = new Set<string>(FILE_ACQUISITION_DONE_CHECKS);
  return ledger.all().some((record) => done.has(record.checkId) && record.outcome === "pass");
}

export function shouldInjectFileAcquisitionPlaybook(input: {
  userMessage: string;
  todos?: Array<{ status: string; content: string }>;
  evidenceLedger?: { all(): readonly { checkId: string; outcome: string }[] };
}): boolean {
  if (!sniffFileAcquisitionIntent(input)) return false;
  return !acquisitionChecksAlreadyPassed(input.evidenceLedger);
}

/**
 * Broad playbook for acquiring external files (assets, fonts, datasets, archives — not game-only).
 * Tool names appear only for tools on this request's surface; `undefined` means the surface is unknown.
 */
export function buildFileAcquisitionPlaybook(offeredToolNames?: ReadonlySet<string>): string {
  const named = (...names: string[]): string =>
    names
      .filter((name) => offeredToolNames === undefined || offeredToolNames.has(name))
      .map((name) => `\`${name}\``)
      .join(" / ");
  const using = (...names: string[]): string => {
    const list = named(...names);
    return list ? ` (${list})` : "";
  };
  return `[FILE ACQUISITION PLAYBOOK]
This task involves downloading or integrating external files. Follow this sequence (retry downloads at most twice):

1. **Locate source** — find an official URL (release page, CDN, docs)${using("web_search", "web_fetch")}. Prefer HTTPS direct links.
2. **Download** — into the project (e.g. \`assets/\`, \`public/\`, \`data/\`)${using("download_file")}. Record expected byte size when known.
3. **Verify** — check size and type${using("workspace_read", "shell_exec")}; abort if empty or HTML error page.
4. **Extract** — archives: unpack${using("shell_exec")} and list extracted paths before wiring.
5. **Wire** — reference files from code (import paths, \`<link href>\`, \`drawImage\`, \`fetch('./data/...')\`, CSS \`url()\`). Remove placeholder stubs.
6. **Check** — verify the integration if scripts/HTML changed${using("workspace_verify_project")}.

Do NOT skip download because a permission prompt failed once — retry with a narrower command or ask the user. Do NOT leave emoji/color blocks when real files were requested.`;
}
