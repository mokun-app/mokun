import { DocSyncService } from "@mokun/runtime";

function openService(): DocSyncService {
  return new DocSyncService({ workspaceRoot: process.cwd() });
}

export async function runDocsDetectCommand(): Promise<number> {
  const service = openService();
  const detected = await service.detect();
  for (const item of detected) {
    console.log(`- ${item.tech}@${item.version}`);
  }
  service.close();
  return 0;
}

/** `args` = the words after `docs sync`. */
export async function runDocsSyncCommand(args: string[]): Promise<number> {
  const service = openService();
  const techVersionArg = args[0];

  let syncResult;
  if (techVersionArg && techVersionArg.includes("@")) {
    const [tech, version] = techVersionArg.split("@");
    if (!tech || !version) {
      throw new Error("Usage: mokun docs sync [<tech>@<version>]");
    }
    syncResult = await service.sync({ tech, version });
  } else {
    syncResult = await service.sync();
  }

  for (const item of syncResult.synced) {
    console.log(`- synced ${item.tech}@${item.version} (${item.pages} pages)`);
  }
  service.close();
  return 0;
}

export async function runDocsStatusCommand(): Promise<number> {
  const service = openService();
  const status = await service.status();
  for (const item of status.items) {
    console.log(
      `- ${item.tech}@${item.version} stale=${item.stale} lastSyncedAt=${new Date(item.lastSyncedAt).toISOString()}`
    );
  }
  service.close();
  return 0;
}

/** `args` = the words after `docs add`. */
export async function runDocsAddCommand(args: string[]): Promise<number> {
  const target = args[0];
  if (!target || !target.includes("@")) {
    throw new Error("Usage: mokun docs add <tech>@<version>");
  }
  const [tech, version] = target.split("@");
  if (!tech || !version) {
    throw new Error("Usage: mokun docs add <tech>@<version>");
  }

  const service = openService();
  await service.add(tech, version);
  console.log(`tracked ${tech}@${version}`);
  service.close();
  return 0;
}

/** `args` = the words after `docs prune`. */
export async function runDocsPruneCommand(args: string[]): Promise<number> {
  const keepArg = args.find((arg) => arg.startsWith("--keep="));
  const keep = keepArg ? Number(keepArg.split("=")[1]) : 2;
  const service = openService();
  const result = await service.prune({ keepVersionsPerTech: keep });
  console.log(`removed snapshots: ${result.removed}`);
  service.close();
  return 0;
}
