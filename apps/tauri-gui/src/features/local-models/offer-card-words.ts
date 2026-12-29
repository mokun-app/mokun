/** What the offer card says in each state; the card itself only lays it out. */

import type { LocalLibraryView } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { lacksSpace, takesText, type LocalModelOffer } from "./local-model-offer.js";
import { diskSize, memorySize, placeText, readsText, targetFolder } from "./local-model-text.js";

/** The onboarding shows the card with Mokun's cup; the settings page has the cup in its header. */
export type OfferPlace = "onboarding" | "settings";

/** The accent line above the title. */
export function offerEyebrow(offer: LocalModelOffer, smaller: boolean): string | null {
  switch (offer.kind) {
    case "looking":
    case "unreachable":
    case "none":
      return null;
    case "suggested":
      return uiText(smaller ? "localModels.offer.smaller" : "localModels.recommendedHere");
    case "installed":
      return uiText("localModels.offer.ready");
    case "downloading":
      switch (offer.download.phase) {
        case "paused":
          return uiText("localModels.download.paused");
        case "failed":
          return uiText("localModels.download.stopped");
        case "waiting":
        case "running":
          return uiText("localModels.download.running");
      }
  }
}

export function offerTitle(offer: LocalModelOffer): string {
  switch (offer.kind) {
    case "looking":
      return uiText("localModels.offer.looking");
    case "unreachable":
      return uiText("localModels.failure.unreachable");
    case "none":
      return uiText("localModels.offer.none");
    case "suggested":
      return offer.suggestion.name;
    case "downloading":
      return offer.download.name;
    case "installed":
      return offer.model.name;
  }
}

/** What the model reads and, once on a card, what Mokun's engine is built on; Settings has that in its header. */
function modelLine(images: boolean, place: OfferPlace, download: string | null = null): string {
  const builtOn = place === "onboarding" ? uiText("localModels.offer.builtOn") : null;
  return [readsText(images), download, builtOn].filter((part) => part !== null).join(" · ");
}

/** The line under the title; a download draws its bar there instead. */
export function offerLine(
  offer: Exclude<LocalModelOffer, { kind: "downloading" }>,
  place: OfferPlace,
  library: LocalLibraryView | null
): { text: string; warns: boolean } {
  const line = (text: string, warns = false): { text: string; warns: boolean } => ({ text, warns });
  switch (offer.kind) {
    case "looking":
      return line(uiText("localModels.offer.lookingDetail"));
    case "unreachable":
      return line(uiText("localModels.offer.unreachableDetail"));
    case "none":
      return line(
        library
          ? uiText("localModels.offer.noneDetailMemory", {
              size: memorySize(library.computer.totalMiB)
            })
          : uiText("localModels.offer.noneDetail")
      );
    case "installed":
      return line(modelLine(offer.model.images, place));
    case "suggested": {
      const size = diskSize(offer.suggestion.downloadBytes);
      return library && lacksSpace(offer.suggestion, library)
        ? line(
            uiText("localModels.needsSpace", { size, place: placeText(targetFolder(library)) }),
            true
          )
        : line(
            modelLine(offer.suggestion.images, place, uiText("localModels.text.download", { size }))
          );
    }
  }
}

/** The quiet line at the foot: what to do meanwhile, or in Settings what the model takes. */
export function offerNote(
  offer: LocalModelOffer,
  place: OfferPlace,
  library: LocalLibraryView | null
): string | null {
  switch (offer.kind) {
    case "none":
    case "unreachable":
    case "looking":
    case "installed":
      return null;
    case "downloading": {
      const moves = offer.download.phase === "running" || offer.download.phase === "waiting";
      return place === "onboarding" && moves ? uiText("localModels.offer.goAhead") : null;
    }
    case "suggested":
      return place === "settings" && library ? takesText(offer.suggestion, library) : null;
  }
}
