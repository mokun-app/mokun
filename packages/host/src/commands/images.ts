import path from "node:path";

import {
  DEFAULT_IMAGE_BUDGET_POLICY,
  ImageBudgetManager,
  ImageIngestionService,
  gateVisionModel,
  normalizeAttachPath
} from "@mokun/runtime";

import { loadCapabilities, type ModelCommandEnv } from "./models.js";

/** `mokun images inspect <path> [--model <modelId>]`; `args` = the words after `images inspect`. */
export async function runImagesInspectCommand(
  args: string[],
  env: ModelCommandEnv
): Promise<number> {
  const userPath = args[0];
  if (!userPath) {
    throw new Error("Usage: mokun images inspect <path> [--model <modelId>]");
  }

  const workspaceRoot = process.cwd();
  const imagePath = normalizeAttachPath(workspaceRoot, userPath);
  const ingestion = new ImageIngestionService({
    tempRootDir: path.join(workspaceRoot, ".mokun", "tmp", "images")
  });

  const ingestionResult = await ingestion.ingestFromPath("cli-inspect", imagePath);
  if (!ingestionResult.attachment) {
    for (const issue of ingestionResult.issues) {
      console.log(`- [${issue.code}] ${issue.message}`);
    }
    return 0;
  }

  const budget = new ImageBudgetManager(DEFAULT_IMAGE_BUDGET_POLICY).evaluate([
    ingestionResult.attachment
  ]);

  const modelFlagIndex = args.indexOf("--model");
  const selectedModel =
    modelFlagIndex >= 0
      ? args[modelFlagIndex + 1]
      : (await env.selectionStore.getModelForRole("main")).modelId;

  await loadCapabilities(env);
  const visionGate = selectedModel
    ? gateVisionModel(selectedModel, env.capabilityRegistry)
    : { allowed: false, reason: "No vision model selected" };

  console.log(`attachment: ${ingestionResult.attachment.id}`);
  console.log(
    `image: ${ingestionResult.attachment.width}x${ingestionResult.attachment.height} ${ingestionResult.attachment.sizeBytes} bytes`
  );
  console.log(`budget allowed: ${budget.allowed}`);
  console.log(`estimated token impact: ${budget.estimatedTokenImpact}`);
  console.log(`vision model: ${selectedModel ?? "(none)"}`);
  console.log(`vision allowed: ${visionGate.allowed}`);
  if (visionGate.reason) {
    console.log(`vision reason: ${visionGate.reason}`);
  }
  return 0;
}
