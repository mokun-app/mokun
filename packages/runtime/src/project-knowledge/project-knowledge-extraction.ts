/** One file's title and chunks, read through the document plane or the code chunkers. */

import path from "node:path";

import { extractDocumentText } from "../tools/document-extractor.js";
import { extractDocumentArtifact } from "../tools/document/extract-artifact.js";
import { runCooperatively, type CooperativeSlice } from "../utils/cooperative-slice.js";
import { chunkForKind, type KnowledgeChunk } from "./project-knowledge-chunking.js";
import { chunkDocumentArtifactSteps } from "./project-knowledge-document-chunks.js";
import type { CandidateFile } from "./project-knowledge-helpers.js";
import {
  sourceWithoutMachineTextSteps,
  withoutMachineTextSteps
} from "./project-knowledge-machine-chunks.js";

export async function extractChunks(
  candidate: CandidateFile,
  absolute: string,
  sizeBytes: number,
  slice: CooperativeSlice
): Promise<{
  title: string;
  chunks: KnowledgeChunk[];
  ocrPages: number;
  limitation?: string;
  generated?: boolean;
}> {
  const fallbackTitle = candidate.label || path.basename(absolute);
  // A user folder reads every file through the document plane — notes and
  // calendars too — so each gets its file card (level "files"); text chunked
  // on its own had none, and "which file holds the rules?" never found
  // `Notizen/Vergaberegeln.md`. Code keeps its chunkers.
  if (candidate.kind !== "code") {
    const artifact = await extractDocumentArtifact(absolute);
    if (artifact.extractionOutcome === "unavailable" || artifact.extractionOutcome === "failed") {
      throw new Error(artifact.error ?? "document could not be read");
    }
    const machine = await runCooperatively(
      withoutMachineTextSteps(artifact, {
        label: fallbackTitle,
        kindWord: artifact.kind,
        sizeBytes
      }),
      slice
    );
    if (machine.card) {
      return generatedCard(fallbackTitle, machine.card, machine.limitation);
    }
    const chunked = await runCooperatively(
      chunkDocumentArtifactSteps(machine.artifact, fallbackTitle),
      slice
    );
    const limitation = [artifact.limitation?.message, machine.limitation, chunked.limitation]
      .filter(Boolean)
      .join(" ");
    return {
      title: fallbackTitle,
      chunks: chunked.chunks,
      ocrPages: artifact.units.filter((unit) => unit.ocr).length,
      ...(limitation ? { limitation } : {})
    };
  }
  const extracted = await extractDocumentText(absolute, { purpose: "analysis" });
  const title = candidate.label || extracted.filename || path.basename(absolute);
  const machine = await runCooperatively(
    sourceWithoutMachineTextSteps(extracted.text, {
      label: title,
      kindWord: "code",
      sizeBytes
    }),
    slice
  );
  if (machine.card) return generatedCard(title, machine.card, machine.limitation);
  const chunked = await chunkForKind(candidate.kind, absolute, machine.text, slice);
  const limitation = [machine.limitation, chunked.limitation].filter(Boolean).join(" ");
  return {
    title,
    chunks: chunked.chunks,
    ocrPages: 0,
    ...(limitation ? { limitation } : {})
  };
}

/** A file that is machine output through and through: its card is all that is indexed. */
function generatedCard(title: string, card: KnowledgeChunk, limitation: string | undefined) {
  return {
    title,
    chunks: [card],
    ocrPages: 0,
    generated: true,
    ...(limitation ? { limitation } : {})
  };
}
